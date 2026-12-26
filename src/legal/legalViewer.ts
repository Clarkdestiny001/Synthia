import type { LegalDocId } from "./documents";

/**
 * Any screen can open the Terms or the Privacy Policy without knowing about the app shell: it sends this event and the
 * shell shows the document on top of whatever is open. The screen underneath stays mounted, so a half filled sign-up
 * form is still there when the person comes back.
 */
export const LEGAL_EVENT = "synthia:open-legal";

export function openLegalDoc(doc: LegalDocId): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<LegalDocId>(LEGAL_EVENT, { detail: doc }));
}
