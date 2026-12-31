/**
 * Tells whether a saved recommendation went through the server's platform knowledge check.
 * The server writes "Checked against the platform knowledge (version X):" at the start of every new
 * recommendation. Older ones (made before the check existed) do not have it and are shown as not checked,
 * never as verified. Her own text cannot imitate the note, the server strips that phrase from what she writes.
 */
export interface ProposalCheck {
  checked: boolean;
  version: string | null;
}

const MARKER = /^Checked against the platform knowledge \(version ([0-9][0-9.]{0,20})\):/;

export function proposalCheckState(detail: string | null | undefined): ProposalCheck {
  const match = MARKER.exec((detail ?? "").trim());
  return match ? { checked: true, version: match[1] } : { checked: false, version: null };
}

/** The detail without the server's check sentence prefix, since the label above already says it. */
export function proposalBody(detail: string | null | undefined): string {
  const text = (detail ?? "").trim();
  return text.replace(/^Checked against the platform knowledge \(version [0-9][0-9.]{0,20}\):\s*/, "");
}
