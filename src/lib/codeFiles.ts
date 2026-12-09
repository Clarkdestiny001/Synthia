/**
 * Everything the code block toolbar needs besides the buttons themselves: working out the language and the
 * file name of a code block, choosing the right file extension, and writing a small PDF. No dependencies.
 * All of it is plain text handling, so it can be tested without a browser.
 */

// ---------------------------------------------------------------------------
// Languages and extensions
// ---------------------------------------------------------------------------
/** What a language tag on a code fence means, mapped to a file extension. */
const EXTENSIONS: Record<string, string> = {
  html: "html",
  htm: "html",
  xhtml: "html",
  css: "css",
  scss: "scss",
  sass: "sass",
  less: "less",
  js: "js",
  javascript: "js",
  node: "js",
  mjs: "mjs",
  cjs: "cjs",
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  jsx: "jsx",
  py: "py",
  python: "py",
  python3: "py",
  sql: "sql",
  json: "json",
  jsonc: "json",
  json5: "json",
  md: "md",
  markdown: "md",
  sh: "sh",
  bash: "sh",
  shell: "sh",
  zsh: "sh",
  powershell: "ps1",
  ps1: "ps1",
  bat: "bat",
  yaml: "yaml",
  yml: "yml",
  xml: "xml",
  svg: "svg",
  java: "java",
  c: "c",
  h: "h",
  cpp: "cpp",
  "c++": "cpp",
  cc: "cpp",
  cs: "cs",
  csharp: "cs",
  go: "go",
  golang: "go",
  rs: "rs",
  rust: "rs",
  php: "php",
  rb: "rb",
  ruby: "rb",
  swift: "swift",
  kt: "kt",
  kotlin: "kt",
  dart: "dart",
  lua: "lua",
  r: "r",
  vue: "vue",
  svelte: "svelte",
  toml: "toml",
  ini: "ini",
  csv: "csv",
  diff: "diff",
  patch: "patch",
  graphql: "graphql",
  gql: "graphql",
  txt: "txt",
  text: "txt",
  plaintext: "txt",
  plain: "txt",
};

const KNOWN_EXTENSIONS = new Set(Object.values(EXTENSIONS).concat(["env", "lock", "conf", "cfg", "gitignore"]));

const MIME_BY_EXTENSION: Record<string, string> = {
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  json: "application/json",
  xml: "text/xml",
  svg: "image/svg+xml",
  md: "text/markdown",
  csv: "text/csv",
};

/** The extension for a language tag, or null when the tag is empty or not recognised. */
export function extensionForLanguage(language: string): string | null {
  const key = language.trim().toLowerCase();
  if (!key) return null;
  return EXTENSIONS[key] ?? null;
}

/** Looks at the code itself when there is no usable language tag. */
export function sniffExtension(code: string): string {
  const head = code.slice(0, 400).trimStart();
  if (/^<!doctype html|^<html[\s>]/i.test(head)) return "html";
  if (/^<svg[\s>]/i.test(head)) return "svg";
  if (/^<\?xml/i.test(head)) return "xml";
  if (/^#!.*\b(python|python3)\b/.test(head)) return "py";
  if (/^#!.*\b(bash|sh|zsh)\b/.test(head)) return "sh";
  if ((head.startsWith("{") || head.startsWith("[")) && code.length < 200_000) {
    try {
      JSON.parse(code);
      return "json";
    } catch {
      // Not JSON after all.
    }
  }
  return "txt";
}

// ---------------------------------------------------------------------------
// Reading the fence line and the text around a block
// ---------------------------------------------------------------------------
const FILENAME = /^[\w@][\w@.+-]*(?:\/[\w@.+-]+)*\.[A-Za-z][A-Za-z0-9]{0,7}$/;

function isFilename(value: string): boolean {
  if (!FILENAME.test(value)) return false;
  const extension = value.slice(value.lastIndexOf(".") + 1).toLowerCase();
  return KNOWN_EXTENSIONS.has(extension);
}

export interface FenceInfo {
  language: string;
  filename: string | null;
}

/**
 * Reads what comes after the three backticks. Understands "html", "html index.html", "html:index.html",
 * 'js title="app.js"', "filename=app.js" and a bare "index.html".
 */
export function parseFenceInfo(info: string): FenceInfo {
  const text = info.trim();
  if (!text) return { language: "", filename: null };

  const keyed = /(?:title|file|filename|name|path)\s*[=:]\s*["']?([^"'\s]+)["']?/i.exec(text);
  const tokens = text
    .replace(/["']/g, " ")
    .split(/[\s:]+/)
    .filter(Boolean);

  let language = "";
  let filename: string | null = keyed && isFilename(keyed[1]) ? keyed[1] : null;

  tokens.forEach((token, index) => {
    if (isFilename(token)) {
      if (!filename) filename = token;
      if (index === 0) language = token.slice(token.lastIndexOf(".") + 1).toLowerCase();
    } else if (index === 0 && /^[A-Za-z][\w+#.-]*$/.test(token)) {
      language = token.toLowerCase();
    }
  });
  return { language, filename };
}

/** A line of prose just above a code block that is only a file name, like "**index.html**" or "File: app.js". */
export function filenameFromHint(hint: string): string | null {
  let line = hint.replace(/[*_`#>]/g, " ").trim();
  line = line.replace(/^(?:\d+[.)]\s*|[-•]\s+)/, "").trim();
  line = line.replace(/:$/, "").trim();
  line = line.replace(/^(?:file(?:name)?|path)\s*[:\-]?\s*/i, "").trim();
  if (!line || line.length > 80 || /\s/.test(line)) return null;
  return isFilename(line) ? line : null;
}

/** A first line comment that is only a file name, like "<!-- index.html -->" or "// app.js". */
export function filenameFromFirstLine(code: string): string | null {
  const first = code.split("\n", 1)[0] ?? "";
  const match = /^\s*(?:<!--|\/\*|\/\/|#|--|;)\s*(?:file(?:name)?\s*[:\-]?\s*)?([\w@][\w@.+/-]*\.[A-Za-z][A-Za-z0-9]{0,7})\s*(?:-->|\*\/)?\s*$/i.exec(first);
  return match && isFilename(match[1]) ? match[1] : null;
}

export interface CodeFileInfo {
  /** What the header shows: the file name if the character gave one, otherwise the language, otherwise "code". */
  label: string;
  /** The name the saved file gets. */
  saveName: string;
  /** True when the character named the file. */
  named: boolean;
  extension: string;
}

/** Works out the display label and save name for one code block. */
export function describeCodeBlock(info: string, code: string, hint: string): CodeFileInfo {
  const fence = parseFenceInfo(info);
  const given = fence.filename ?? filenameFromHint(hint) ?? filenameFromFirstLine(code);

  if (given) {
    const base = given.slice(given.lastIndexOf("/") + 1);
    return { label: given, saveName: sanitizeFileName(base), named: true, extension: base.slice(base.lastIndexOf(".") + 1).toLowerCase() };
  }

  const lower = fence.language.toLowerCase();
  if (lower === "dockerfile") return { label: "dockerfile", saveName: "Dockerfile", named: false, extension: "" };
  const extension = extensionForLanguage(fence.language) ?? sniffExtension(code);
  return { label: fence.language || "code", saveName: `code.${extension}`, named: false, extension };
}

/** Keeps a file name safe to save: no folders, no characters a file system rejects. */
export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").trim();
  return (cleaned || "code.txt").slice(0, 80);
}

/** The same name with the extension swapped for .pdf. */
export function pdfFileName(saveName: string): string {
  const dot = saveName.lastIndexOf(".");
  const base = dot > 0 ? saveName.slice(0, dot) : saveName;
  return `${base}.pdf`;
}

export function mimeForFileName(name: string): string {
  // A name with no extension (Dockerfile) as text/plain gets ".txt" added by some browsers, so it is sent as plain bytes.
  if (!name.includes(".")) return "application/octet-stream";
  const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return `${MIME_BY_EXTENSION[extension] ?? "text/plain"};charset=utf-8`;
}

// ---------------------------------------------------------------------------
// A minimal PDF writer. Monospaced text, A4, wrapped lines, page headers. No library.
// ---------------------------------------------------------------------------
const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 40;
const FONT_SIZE = 9;
const LEADING = 11.5;
const CHAR_WIDTH = FONT_SIZE * 0.6;

/** Escapes text for a PDF string. Characters the built in font cannot show become "?". */
function pdfText(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 40) out += "\\(";
    else if (code === 41) out += "\\)";
    else if (code === 92) out += "\\\\";
    else if (code >= 32 && code <= 126) out += value[i];
    else if (code >= 160 && code <= 255) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += "?";
  }
  return out;
}

function wrapLine(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const parts: string[] = [];
  for (let at = 0; at < line.length; at += width) parts.push(line.slice(at, at + width));
  return parts;
}

/** Lays code out as rows of text, with optional line numbers, wrapping what is too long for the page. */
export function layoutPdfRows(code: string, lineNumbers: boolean): string[] {
  const columns = Math.floor((PAGE_W - MARGIN * 2) / CHAR_WIDTH);
  const lines = code.replace(/\r\n?/g, "\n").split("\n");
  const numberWidth = lineNumbers ? String(lines.length).length : 0;
  const gutter = lineNumbers ? numberWidth + 2 : 0;
  const width = Math.max(20, columns - gutter);
  const rows: string[] = [];
  lines.forEach((line, index) => {
    wrapLine(line.replace(/\t/g, "  "), width).forEach((chunk, part) => {
      const prefix = lineNumbers ? (part === 0 ? `${String(index + 1).padStart(numberWidth)}  ` : " ".repeat(gutter)) : "";
      rows.push(prefix + chunk);
    });
  });
  return rows;
}

/** Builds a PDF file. Every byte written is plain ASCII, so string length equals byte length. */
export function buildPdf(title: string, code: string, lineNumbers: boolean): Uint8Array {
  const top = PAGE_H - MARGIN - 22;
  const perPage = Math.floor((top - MARGIN) / LEADING);
  const rows = layoutPdfRows(code, lineNumbers);
  const pages: string[][] = [];
  for (let at = 0; at < rows.length; at += perPage) pages.push(rows.slice(at, at + perPage));
  if (pages.length === 0) pages.push([""]);

  const objects: string[] = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  const kids = pages.map((_, index) => `${5 + index * 2} 0 R`).join(" ");
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";

  pages.forEach((pageRows, index) => {
    const pageId = 5 + index * 2;
    const contentId = pageId + 1;
    const body = [`BT /F2 8 Tf ${MARGIN} ${PAGE_H - MARGIN} Td (${pdfText(title)}) Tj ET`];
    body.push(`BT /F2 8 Tf ${PAGE_W - MARGIN - 44} ${PAGE_H - MARGIN} Td (${index + 1} / ${pages.length}) Tj ET`);
    body.push(`BT /F1 ${FONT_SIZE} Tf ${LEADING} TL ${MARGIN} ${top} Td`);
    pageRows.forEach((row, rowIndex) => body.push(`${rowIndex === 0 ? "" : "T* "}(${pdfText(row)}) Tj`));
    body.push("ET");
    const stream = body.join("\n");
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  let file = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = file.length;
    file += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefAt = file.length;
  file += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) file += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;

  const bytes = new Uint8Array(file.length);
  for (let i = 0; i < file.length; i += 1) bytes[i] = file.charCodeAt(i) & 0x7f;
  return bytes;
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------
/** Downloads a blob as a file. Works on phones: the link click is what starts the save. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function saveCodeFile(code: string, fileName: string): void {
  downloadBlob(new Blob([code], { type: mimeForFileName(fileName) }), fileName);
}

export function saveCodePdf(title: string, code: string, fileName: string, lineNumbers: boolean): void {
  const bytes = buildPdf(title, code, lineNumbers);
  downloadBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), fileName);
}
