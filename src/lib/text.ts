/**
 * Models love long dashes. This removes them from replies for good, no matter
 * what the model was told: dashes become commas, and leftover punctuation
 * clumps are tidied up. The dash characters are built from their character
 * codes so this file stays plain ASCII.
 */
const EM = String.fromCharCode(0x2014);
const BAR = String.fromCharCode(0x2015);
const EN = String.fromCharCode(0x2013);
const ELLIPSIS = String.fromCharCode(0x2026);

const NUMBER_RANGE = new RegExp("(\\d)\\s*" + EN + "\\s*(\\d)", "g");
const LONG_DASH = new RegExp("[ \\t]*[" + EM + BAR + EN + "][ \\t]*", "g");
const COMMA_BEFORE_PUNCT = new RegExp(",\\s*([.!?;:" + ELLIPSIS + "])", "g");

function cleanProse(text: string, atStart: boolean): string {
  let out = text
    .replace(NUMBER_RANGE, "$1 to $2")
    .replace(LONG_DASH, ", ")
    .replace(/(\S)[ \t]+--+[ \t]+/g, "$1, ")
    .replace(/(\S)[ \t]+-[ \t]+/g, "$1, ")
    .replace(/,\s*,+/g, ",")
    .replace(COMMA_BEFORE_PUNCT, "$1")
    .replace(/[ \t]{2,}/g, " ");
  if (atStart) out = out.replace(/^\s*,\s*/, "");
  return out;
}

/**
 * Code must stay exactly as written: dashes mean minus, indentation matters.
 * So fenced code blocks and `inline code` are skipped and only the prose
 * around them is cleaned.
 */
export function stripDashes(text: string): string {
  const parts = text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g);
  return parts
    .map((part, index) => (index % 2 === 1 ? part : cleanProse(part, index === 0)))
    .join("")
    .trim();
}
