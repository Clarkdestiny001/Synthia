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
const LONG_DASH = new RegExp("\\s*[" + EM + BAR + EN + "]\\s*", "g");
const COMMA_BEFORE_PUNCT = new RegExp(",\\s*([.!?;:" + ELLIPSIS + "])", "g");

export function stripDashes(text: string): string {
  return text
    .replace(NUMBER_RANGE, "$1 to $2")
    .replace(LONG_DASH, ", ")
    .replace(/\s+--+\s+/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/,\s*,+/g, ",")
    .replace(COMMA_BEFORE_PUNCT, "$1")
    .replace(/^\s*,\s*/, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
