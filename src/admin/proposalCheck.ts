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

/** The detail without the server's check sentence prefix and basis lines, since the labels above already say it. */
export function proposalBody(detail: string | null | undefined): string {
  const text = (detail ?? "").trim();
  return text
    .replace(/^Checked against the platform knowledge \(version [0-9][0-9.]{0,20}\):\s*/, "")
    .replace(/^(Basis|Evidence):.*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface ProposalBasis {
  kind: "confirmed" | "improvement" | "needs_info" | "unstated";
  label: string;
  evidence: string | null;
  serverNote: string | null;
}

const LABELS: Record<string, ProposalBasis["kind"]> = {
  "Confirmed problem": "confirmed",
  "Possible improvement": "improvement",
  "Not enough information": "needs_info",
};

/** What kind of recommendation this is and the evidence given, as written by the server. Older ones have none. */
export function proposalBasis(detail: string | null | undefined): ProposalBasis {
  const text = detail ?? "";
  const basis = /^Basis: (Confirmed problem|Possible improvement|Not enough information|Not stated)\.(?: Server note: (.*))?$/m.exec(text);
  if (!basis) return { kind: "unstated", label: "Not stated", evidence: null, serverNote: null };
  const evidence = /^Evidence: (.*)$/m.exec(text)?.[1]?.trim() ?? null;
  return { kind: LABELS[basis[1]] ?? "unstated", label: basis[1], evidence: evidence && evidence !== "none given" ? evidence : null, serverNote: basis[2]?.trim() || null };
}
