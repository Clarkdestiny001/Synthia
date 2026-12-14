/**
 * Turns a reply into prose, inline snippets and delivered files.
 *
 * A code block becomes a file attachment when it clearly is a file: the character named it, it is a whole HTML
 * page, or it is long. Small unnamed snippets stay inline like before. All the file blocks of one reply are
 * gathered into ONE list placed where the first file appeared, so a multi file answer reads as one tidy group
 * and no file is dropped. Plain text handling only, so it can be tested without a browser.
 */
import { describeCodeBlock, filenameFromHint, parseFenceInfo, sanitizeFileName, sniffExtension, extensionForLanguage } from "./codeFiles";
import { formatNumber, tr } from "../i18n";

/** A code block this long or longer is delivered as a file even when nobody named it. */
export const FILE_MIN_LINES = 40;

export interface RawBlock {
  kind: "code";
  info: string;
  code: string;
  /** False when the reply ended before the closing fence, so the block is unfinished. */
  closed: boolean;
}
export interface TextBlock {
  kind: "text";
  text: string;
}
export type Block = RawBlock | TextBlock;

export interface ChatFile {
  /** Unique within the reply. */
  id: string;
  /** What the card shows. May include a folder, like "css/style.css". */
  label: string;
  /** The name a saved copy gets. Never has a folder. */
  saveName: string;
  extension: string;
  language: string;
  code: string;
  lines: number;
  bytes: number;
  /** The reply stopped before this file was finished. */
  incomplete: boolean;
}

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "snippet"; info: string; code: string; hint: string }
  | { kind: "files"; files: ChatFile[] };

/** Splits the reply into prose and fenced code blocks. An unfinished fence runs to the end. */
export function splitBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const fence = /```([^\n`]*)\n?([\s\S]*?)(```|$)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text)) !== null) {
    if (match.index > last) blocks.push({ kind: "text", text: text.slice(last, match.index) });
    blocks.push({ kind: "code", info: match[1].trim(), code: match[2].replace(/\n$/, ""), closed: match[3] === "```" });
    last = match.index + match[0].length;
    if (match[0].length === 0) fence.lastIndex += 1;
  }
  if (last < text.length) blocks.push({ kind: "text", text: text.slice(last) });
  return blocks;
}

function lineCount(code: string): number {
  if (code === "") return 0;
  let lines = 1;
  for (let i = 0; i < code.length; i += 1) if (code.charCodeAt(i) === 10) lines += 1;
  return lines;
}

function byteCount(code: string): number {
  let bytes = 0;
  for (let i = 0; i < code.length; i += 1) {
    const c = code.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

function isWholeHtmlPage(code: string): boolean {
  return /^\s*(?:<!doctype html|<html[\s>])/i.test(code.slice(0, 400));
}

/** The last non empty line of the prose before a block, or "". A file name on its own line there names the file. */
function lastLineOf(block: Block | undefined): string {
  if (!block || block.kind !== "text") return "";
  const lines = block.text.split("\n").filter((line) => line.trim() !== "");
  return lines.length > 0 ? lines[lines.length - 1] : "";
}

/** Removes the last non empty line of a prose block. Used when that line was only the file's name. */
function dropLastLine(text: string): string {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (lines[i].trim() !== "") {
      lines.splice(i, 1);
      break;
    }
  }
  return lines.join("\n");
}

/** Whether this block is delivered as a file, and under which hint-derived name. */
function wantsFile(block: RawBlock, hint: string): boolean {
  const described = describeCodeBlock(block.info, block.code, hint);
  if (described.named) return true;
  if (isWholeHtmlPage(block.code)) return true;
  return lineCount(block.code) >= FILE_MIN_LINES;
}

/** Makes "code.html" style fallback names unique inside one reply: code.html, code-2.html. */
function uniqueName(base: string, used: Map<string, number>): string {
  const count = (used.get(base) ?? 0) + 1;
  used.set(base, count);
  if (count === 1) return base;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? `${base.slice(0, dot)}-${count}${base.slice(dot)}` : `${base}-${count}`;
}

/** Builds the file model for one block. */
function toFile(block: RawBlock, hint: string, index: number, used: Map<string, number>): ChatFile {
  const described = describeCodeBlock(block.info, block.code, hint);
  const fence = parseFenceInfo(block.info);
  let label = described.label;
  let saveName = described.saveName;
  let extension = described.extension;

  if (!described.named && described.saveName === "Dockerfile") {
    label = uniqueName("Dockerfile", used);
    saveName = "Dockerfile";
  } else if (!described.named) {
    // Unnamed files get a sensible name: a whole page is index.html, anything else is code.<ext>.
    if (isWholeHtmlPage(block.code)) {
      label = uniqueName("index.html", used);
      extension = "html";
    } else {
      const ext = extensionForLanguage(fence.language) ?? sniffExtension(block.code);
      label = uniqueName(`code.${ext}`, used);
      extension = ext;
    }
    saveName = sanitizeFileName(label);
  }
  return {
    id: `f${index}`,
    label,
    saveName,
    extension,
    language: fence.language || extension,
    code: block.code,
    lines: lineCount(block.code),
    bytes: byteCount(block.code),
    incomplete: !block.closed,
  };
}

/** True when the reply carries the "cut off" warning the server adds to an unfinished reply. */
export function replyWasCutOff(text: string): boolean {
  return text.includes("⚠️ Cut off");
}

/**
 * Plans how a whole reply is shown. Prose stays in order, small snippets stay where they are, and every file
 * block is collected into one group at the position of the first file.
 */
export function planReply(text: string): Segment[] {
  const blocks = splitBlocks(text);
  const segments: Segment[] = [];
  const files: ChatFile[] = [];
  const used = new Map<string, number>();
  let groupAt = -1;
  const cutOff = replyWasCutOff(text);

  // Work out first which code blocks are files, because a file name line above one must be removed from the prose.
  const isFile: boolean[] = blocks.map(() => false);
  const consumeHint: boolean[] = blocks.map(() => false);
  blocks.forEach((block, i) => {
    if (block.kind !== "code") return;
    const hint = lastLineOf(blocks[i - 1]);
    if (wantsFile(block, hint)) {
      isFile[i] = true;
      const fence = parseFenceInfo(block.info);
      // The hint names the file only when the fence itself did not.
      if (!fence.filename && filenameFromHint(hint)) consumeHint[i] = true;
    }
  });

  const prose = blocks.map((block) => (block.kind === "text" ? block.text : ""));
  blocks.forEach((_block, i) => {
    if (consumeHint[i] && blocks[i - 1]?.kind === "text") prose[i - 1] = dropLastLine(prose[i - 1]);
  });

  blocks.forEach((block, i) => {
    if (block.kind === "text") {
      if (prose[i].trim() !== "") segments.push({ kind: "text", text: prose[i] });
      return;
    }
    const hint = lastLineOf(blocks[i - 1]);
    if (isFile[i]) {
      const file = toFile(block, hint, files.length, used);
      files.push(file);
      if (groupAt < 0) {
        groupAt = segments.length;
        segments.push({ kind: "files", files });
      }
    } else {
      segments.push({ kind: "snippet", info: block.info, code: block.code, hint });
    }
  });

  if (cutOff && files.length > 0) files[files.length - 1].incomplete = true;
  return segments;
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------
export type PreviewKind = "html" | "svg" | null;

/** What a file previews as. A CSS or JS file previews the project's HTML page when the reply has one. */
export function previewKindOf(file: ChatFile, group: ChatFile[]): PreviewKind {
  const ext = file.extension.toLowerCase();
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "svg") return "svg";
  if (ext === "css" || ext === "js" || ext === "mjs") return pageFor(file, group) ? "html" : null;
  return null;
}

/** The HTML file that goes with a CSS or JS file: one that links it, otherwise the first HTML file. */
export function pageFor(file: ChatFile, group: ChatFile[]): ChatFile | null {
  const pages = group.filter((candidate) => /^(html|htm)$/i.test(candidate.extension));
  if (pages.length === 0) return null;
  const base = baseName(file.label).toLowerCase();
  const linking = pages.find((page) => referencesOf(page.code).some((ref) => baseName(normalizeRef(ref)).toLowerCase() === base));
  return linking ?? pages[0];
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** "./css/a.css?v=2#x" becomes "css/a.css". */
export function normalizeRef(ref: string): string {
  return ref.trim().replace(/[?#].*$/, "").replace(/^(?:\.\/)+/, "").replace(/^\/+/, "");
}

function isLocalRef(ref: string): boolean {
  const value = ref.trim();
  if (!value) return false;
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value);
}

const LINK_TAG = /<link\b[^>]*>/gi;
const SCRIPT_TAG = /<script\b([^>]*)>\s*<\/script\s*>/gi;

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
}

/** Every local file an HTML page links to: stylesheets and scripts. */
export function referencesOf(html: string): string[] {
  const refs: string[] = [];
  for (const tag of html.match(LINK_TAG) ?? []) {
    if (/rel\s*=\s*["']?stylesheet/i.test(tag)) {
      const href = attr(tag, "href");
      if (href && isLocalRef(href)) refs.push(href);
    }
  }
  const scripts = new RegExp(SCRIPT_TAG.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = scripts.exec(html)) !== null) {
    const src = attr(match[0], "src");
    if (src && isLocalRef(src)) refs.push(src);
  }
  return refs;
}

function findFile(ref: string, files: ChatFile[]): ChatFile | null {
  const wanted = normalizeRef(ref).toLowerCase();
  const exact = [...files].reverse().find((file) => normalizeRef(file.label).toLowerCase() === wanted);
  if (exact) return exact;
  const base = baseName(wanted);
  return [...files].reverse().find((file) => baseName(file.label).toLowerCase() === base) ?? null;
}

export interface ResolvedPage {
  html: string;
  /** Local files the page links to that are not in the reply. */
  missing: string[];
  /** Files that were inlined. */
  used: string[];
}

/**
 * Builds one self contained page for the preview: each linked stylesheet and script that exists in the reply
 * is put inline, so the preview does not need a server. Links to files that are not in the reply are listed
 * in `missing` and left untouched.
 */
export function resolveReferences(html: string, files: ChatFile[]): ResolvedPage {
  const missing: string[] = [];
  const used: string[] = [];

  let out = html.replace(new RegExp(LINK_TAG.source, "gi"), (tag) => {
    if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = attr(tag, "href");
    if (!href || !isLocalRef(href)) return tag;
    const file = findFile(href, files);
    if (!file) {
      missing.push(normalizeRef(href));
      return tag;
    }
    used.push(file.label);
    return `<style data-from="${file.label.replace(/"/g, "")}">\n${file.code.replace(/<\/style/gi, "<\\/style")}\n</style>`;
  });

  out = out.replace(new RegExp(SCRIPT_TAG.source, "gi"), (tag, attrs: string) => {
    const src = attr(tag, "src");
    if (!src || !isLocalRef(src)) return tag;
    const file = findFile(src, files);
    if (!file) {
      missing.push(normalizeRef(src));
      return tag;
    }
    used.push(file.label);
    const rest = attrs.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, "").trim();
    return `<script${rest ? ` ${rest}` : ""} data-from="${file.label.replace(/"/g, "")}">\n${file.code.replace(/<\/script/gi, "<\\/script")}\n</script>`;
  });

  return { html: out, missing: Array.from(new Set(missing)), used };
}

/** The page the preview shows for a file, or null when it has no preview. */
export function buildPreview(file: ChatFile, group: ChatFile[]): ResolvedPage | null {
  const kind = previewKindOf(file, group);
  if (kind === "svg") {
    return {
      html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%}body{display:grid;place-items:center;background:#fff}svg{max-width:100%;max-height:100vh}</style></head><body>${file.code}</body></html>`,
      missing: [],
      used: [],
    };
  }
  if (kind !== "html") return null;
  const page = /^(html|htm)$/i.test(file.extension) ? file : pageFor(file, group);
  if (!page) return null;
  return resolveReferences(page.code, group);
}

/** A short size label: "412 B", "3.2 KB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const digits = bytes < 10 * 1024 ? 1 : 0;
    return `${formatNumber(bytes / 1024, { minimumFractionDigits: digits, maximumFractionDigits: digits })} KB`;
  }
  return `${formatNumber(bytes / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

/** A readable file type for the card: "HTML", "CSS", "JavaScript", "Python". */
export function typeLabel(extension: string): string {
  const key = extension.toLowerCase();
  const names: Record<string, string> = {
    html: "HTML",
    htm: "HTML",
    css: "CSS",
    scss: "SCSS",
    js: "JavaScript",
    mjs: "JavaScript",
    cjs: "JavaScript",
    jsx: "JSX",
    ts: "TypeScript",
    tsx: "TSX",
    json: "JSON",
    py: "Python",
    sql: "SQL",
    md: "Markdown",
    sh: "Shell",
    yaml: "YAML",
    yml: "YAML",
    xml: "XML",
    svg: "SVG",
    java: "Java",
    c: "C",
    cpp: "C++",
    cs: "C#",
    go: "Go",
    rs: "Rust",
    php: "PHP",
    rb: "Ruby",
    txt: tr("file.typeText"),
    csv: "CSV",
  };
  return names[key] ?? (key ? key.toUpperCase() : tr("file.typeFile"));
}

const hasFilesCache = new Map<string, boolean>();

/** True when a reply would show file cards. Cheap for replies without code, and cached for the rest. */
export function messageHasFiles(text: string): boolean {
  if (!text.includes("```")) return false;
  const cached = hasFilesCache.get(text);
  if (cached !== undefined) return cached;
  const result = planReply(text).some((segment) => segment.kind === "files");
  if (hasFilesCache.size > 300) hasFilesCache.clear();
  hasFilesCache.set(text, result);
  return result;
}
