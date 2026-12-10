/**
 * A small syntax highlighter with no dependencies. It cuts source text into tokens (comment, string, number,
 * keyword, tag, attribute, punctuation) so the file viewer can colour them. It is deliberately simple: it
 * never changes the text, only labels pieces of it, so joining every token gives back the exact source.
 * Very large files are not highlighted at all, which keeps the viewer fast on a phone.
 */

export type TokenKind = "c" | "s" | "n" | "k" | "t" | "a" | "p" | "f";
export interface Token {
  /** A token kind, or "" for plain text. */
  kind: TokenKind | "";
  text: string;
}

export const MAX_HIGHLIGHT_CHARS = 60_000;
export const MAX_HIGHLIGHT_LINES = 2_000;

const JS_KEYWORDS =
  "async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|finally|for|from|function|get|if|implements|import|in|instanceof|interface|let|new|null|of|private|protected|public|readonly|return|set|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|with|yield";
const PY_KEYWORDS =
  "and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield|self";
const SQL_KEYWORDS =
  "select|from|where|insert|into|values|update|set|delete|create|table|alter|drop|index|view|join|inner|left|right|outer|full|on|group|by|order|having|limit|offset|as|and|or|not|null|is|in|like|between|distinct|union|all|case|when|then|else|end|primary|key|foreign|references|default|unique|constraint|if|exists|returning|with|policy|using|check|grant|to|enable|row|level|security|function|returns|begin|declare|language|int|integer|text|varchar|boolean|timestamp|timestamptz|uuid|jsonb|true|false";
const SH_KEYWORDS = "if|then|else|elif|fi|for|while|do|done|case|esac|function|in|return|export|local|echo|cd|exit|source|set|unset";

interface Rule {
  kind: TokenKind;
  /** Source of one regular expression. The rules are joined into one alternation, so no capture groups please. */
  source: string;
}

function build(rules: Rule[], flags = "g"): { regex: RegExp; kinds: TokenKind[] } {
  const parts = rules.map((rule) => `(${rule.source})`);
  return { regex: new RegExp(parts.join("|"), flags), kinds: rules.map((rule) => rule.kind) };
}

function scan(code: string, compiled: { regex: RegExp; kinds: TokenKind[] }): Token[] {
  const tokens: Token[] = [];
  const regex = new RegExp(compiled.regex.source, compiled.regex.flags);
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(code)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    if (match.index > last) tokens.push({ kind: "", text: code.slice(last, match.index) });
    let kind: TokenKind | "" = "";
    for (let i = 0; i < compiled.kinds.length; i += 1) {
      if (match[i + 1] !== undefined) {
        kind = compiled.kinds[i];
        break;
      }
    }
    tokens.push({ kind, text: match[0] });
    last = match.index + match[0].length;
  }
  if (last < code.length) tokens.push({ kind: "", text: code.slice(last) });
  return tokens;
}

const JS = build([
  { kind: "c", source: String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)` },
  { kind: "s", source: String.raw`\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?` },
  { kind: "n", source: String.raw`\b(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b` },
  { kind: "k", source: String.raw`\b(?:${JS_KEYWORDS})\b` },
  { kind: "f", source: String.raw`\b[A-Za-z_$][\w$]*(?=\()` },
]);

const CSS = build([
  { kind: "c", source: String.raw`\/\*[\s\S]*?(?:\*\/|$)` },
  { kind: "s", source: String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?` },
  { kind: "k", source: String.raw`@[\w-]+` },
  { kind: "n", source: String.raw`#[0-9a-fA-F]{3,8}\b|-?\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|vmin|vmax|%|s|ms|deg|fr|ch)?` },
  { kind: "a", source: String.raw`[a-zA-Z-]+(?=\s*:(?!:))` },
  { kind: "t", source: String.raw`[.#][A-Za-z_][\w-]*` },
]);

const PY = build([
  { kind: "c", source: String.raw`#[^\n]*` },
  { kind: "s", source: String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?` },
  { kind: "n", source: String.raw`\b\d+(?:\.\d+)?\b` },
  { kind: "k", source: String.raw`\b(?:${PY_KEYWORDS})\b` },
  { kind: "f", source: String.raw`\b[A-Za-z_]\w*(?=\()` },
]);

const SQL = build(
  [
    { kind: "c", source: String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)` },
    { kind: "s", source: String.raw`'(?:''|[^'])*'?` },
    { kind: "n", source: String.raw`\b\d+(?:\.\d+)?\b` },
    { kind: "k", source: String.raw`\b(?:${SQL_KEYWORDS})\b` },
  ],
  "gi"
);

const SH = build([
  { kind: "c", source: String.raw`#[^\n]*` },
  { kind: "s", source: String.raw`"(?:\\.|[^"\\])*"?|'[^']*'?` },
  { kind: "n", source: String.raw`\b\d+\b` },
  { kind: "k", source: String.raw`\b(?:${SH_KEYWORDS})\b` },
  { kind: "a", source: String.raw`\$\{?[A-Za-z_]\w*\}?` },
]);

const YAML = build([
  { kind: "c", source: String.raw`#[^\n]*` },
  { kind: "s", source: String.raw`"(?:\\.|[^"\\\n])*"?|'[^'\n]*'?` },
  { kind: "a", source: String.raw`^[ \t-]*[\w.-]+(?=\s*:)` },
  { kind: "n", source: String.raw`\b\d+(?:\.\d+)?\b` },
  { kind: "k", source: String.raw`\b(?:true|false|null|yes|no)\b` },
]);
const YAML_M = build(
  [
    { kind: "c", source: String.raw`#[^\n]*` },
    { kind: "s", source: String.raw`"(?:\\.|[^"\\\n])*"?|'[^'\n]*'?` },
    { kind: "a", source: String.raw`^[ \t-]*[\w.-]+(?=\s*:)` },
    { kind: "n", source: String.raw`\b\d+(?:\.\d+)?\b` },
    { kind: "k", source: String.raw`\b(?:true|false|null|yes|no)\b` },
  ],
  "gm"
);

const JSON_RULES = build([
  { kind: "a", source: String.raw`"(?:\\.|[^"\\\n])*"(?=\s*:)` },
  { kind: "s", source: String.raw`"(?:\\.|[^"\\\n])*"?` },
  { kind: "n", source: String.raw`-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b` },
  { kind: "k", source: String.raw`\b(?:true|false|null)\b` },
]);

const MARKUP_TAG = /<!--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?/g;
const ATTRIBUTES = build([
  { kind: "s", source: String.raw`"[^"]*"?|'[^']*'?` },
  { kind: "a", source: String.raw`[\w:@.-]+(?==)` },
]);

/** Colours the inside of one HTML tag: its name, its attributes and their values. */
function tagTokens(tag: string): Token[] {
  const open = /^<\/?[A-Za-z][\w:-]*/.exec(tag);
  if (!open) return [{ kind: "t", text: tag }];
  const out: Token[] = [{ kind: "t", text: open[0] }];
  const rest = tag.slice(open[0].length);
  const close = /\/?>$/.exec(rest);
  const body = close ? rest.slice(0, rest.length - close[0].length) : rest;
  out.push(...scan(body, ATTRIBUTES));
  if (close) out.push({ kind: "t", text: close[0] });
  return out;
}

function markupTokens(code: string): Token[] {
  const out: Token[] = [];
  const regex = new RegExp(MARKUP_TAG.source, "g");
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(code)) !== null) {
    if (match.index > last) out.push({ kind: "", text: code.slice(last, match.index) });
    const text = match[0];
    last = match.index + text.length;
    if (text.startsWith("<!--")) {
      out.push({ kind: "c", text });
      continue;
    }
    out.push(...tagTokens(text));
    // The text between <script> and </script>, or <style> and </style>, is code in another language.
    const raw = /^<(script|style)\b/i.exec(text);
    if (raw && !/\/>$/.test(text)) {
      const end = new RegExp(`</${raw[1]}\\s*>`, "i");
      const rest = code.slice(last);
      const found = end.exec(rest);
      const inner = found ? rest.slice(0, found.index) : rest;
      if (inner.length > 0) out.push(...scan(inner, raw[1].toLowerCase() === "script" ? JS : CSS));
      last += inner.length;
      regex.lastIndex = last;
    }
  }
  if (last < code.length) out.push({ kind: "", text: code.slice(last) });
  return out;
}

/** Which highlighter a file extension or language tag uses, or null for plain text. */
export function highlighterFor(extensionOrLanguage: string): string | null {
  const key = extensionOrLanguage.trim().toLowerCase();
  if (["html", "htm", "xhtml", "xml", "svg", "vue", "svelte"].includes(key)) return "markup";
  if (["js", "mjs", "cjs", "jsx", "ts", "tsx", "javascript", "typescript", "java", "c", "h", "cpp", "cc", "cs", "go", "rs", "php", "swift", "kt", "dart"].includes(key)) return "js";
  if (["css", "scss", "less"].includes(key)) return "css";
  if (["py", "python", "rb"].includes(key)) return "py";
  if (["json", "jsonc"].includes(key)) return "json";
  if (key === "sql") return "sql";
  if (["sh", "bash", "zsh", "shell"].includes(key)) return "sh";
  if (["yaml", "yml", "toml", "ini"].includes(key)) return "yaml";
  return null;
}

/** True when the file is small enough to colour. */
export function canHighlight(code: string): boolean {
  if (code.length > MAX_HIGHLIGHT_CHARS) return false;
  let lines = 1;
  for (let i = 0; i < code.length; i += 1) if (code.charCodeAt(i) === 10) lines += 1;
  return lines <= MAX_HIGHLIGHT_LINES;
}

/** Splits source into coloured tokens. Joining the token texts always gives back the exact source. */
export function highlight(code: string, extensionOrLanguage: string): Token[] {
  const which = highlighterFor(extensionOrLanguage);
  if (!which || !canHighlight(code)) return [{ kind: "", text: code }];
  try {
    switch (which) {
      case "markup":
        return markupTokens(code);
      case "js":
        return scan(code, JS);
      case "css":
        return scan(code, CSS);
      case "py":
        return scan(code, PY);
      case "json":
        return scan(code, JSON_RULES);
      case "sql":
        return scan(code, SQL);
      case "sh":
        return scan(code, SH);
      case "yaml":
        return scan(code, code.includes("\n") ? YAML_M : YAML);
      default:
        return [{ kind: "", text: code }];
    }
  } catch {
    return [{ kind: "", text: code }];
  }
}

/** Cuts a token list into lines. Each line is its own token list, so the viewer can number and wrap lines. */
export function tokensToLines(tokens: Token[]): Token[][] {
  const lines: Token[][] = [[]];
  for (const token of tokens) {
    const parts = token.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part !== "") lines[lines.length - 1].push({ kind: token.kind, text: part });
    });
  }
  return lines;
}
