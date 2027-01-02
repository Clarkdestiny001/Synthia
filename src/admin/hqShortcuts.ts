/**
 * Shortcut buttons under Synthia's replies in HQ. They only open screens you already have (a case, a report, the
 * Characters tab). They never run anything: HQ stays read only, and every real action still happens on its own
 * screen with its own confirmation.
 *
 * A case or report button is only made when the 8 character reference in the reply matches a real case or report
 * that is loaded, so a made up or mistyped reference never becomes a button.
 */

export type HqShortcut =
  | { kind: "case"; id: string; reference: string }
  | { kind: "report"; id: string; reference: string }
  | { kind: "characters" };

const REFERENCE = /\b[0-9A-Fa-f]{8}\b/g;
const CHARACTER_WORDS = /\b(retire[ds]?|retiring|remove (?:the |a |its )?(?:picture|character|avatar)|removal tool|characters tab)\b/i;
const MAX_REFERENCE_BUTTONS = 4;

function referenceOf(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function findHqShortcuts(text: string, known: { caseIds: string[]; reportIds: string[] }): HqShortcut[] {
  const cases = new Map(known.caseIds.map((id) => [referenceOf(id), id] as const));
  const reports = new Map(known.reportIds.map((id) => [referenceOf(id), id] as const));
  const seen = new Set<string>();
  const found: HqShortcut[] = [];
  for (const match of text.matchAll(REFERENCE)) {
    const ref = match[0].toUpperCase();
    if (seen.has(ref)) continue;
    seen.add(ref);
    const caseId = cases.get(ref);
    const reportId = reports.get(ref);
    if (caseId) found.push({ kind: "case", id: caseId, reference: ref });
    if (reportId) found.push({ kind: "report", id: reportId, reference: ref });
    if (found.length >= MAX_REFERENCE_BUTTONS) break;
  }
  if (CHARACTER_WORDS.test(text)) found.push({ kind: "characters" });
  return found;
}

export function shortcutLabel(shortcut: HqShortcut): string {
  if (shortcut.kind === "case") return `Open case ${shortcut.reference}`;
  if (shortcut.kind === "report") return `Open report ${shortcut.reference}`;
  return "Open Characters";
}
