import { Fragment } from "react";
import { BackIcon } from "../components/icons";
import { useT } from "../i18n";
import { PENDING_PREFIX, getLegalDocument, type LegalDocId } from "./documents";

/** Splits text so that every "[To be added by the operator: ...]" marker can be highlighted. */
function renderText(text: string) {
  const parts: Array<{ text: string; pending: boolean }> = [];
  let rest = text;
  while (rest.length > 0) {
    const start = rest.indexOf(PENDING_PREFIX);
    if (start === -1) {
      parts.push({ text: rest, pending: false });
      break;
    }
    const end = rest.indexOf("]", start);
    if (end === -1) {
      parts.push({ text: rest, pending: false });
      break;
    }
    if (start > 0) parts.push({ text: rest.slice(0, start), pending: false });
    parts.push({ text: rest.slice(start, end + 1), pending: true });
    rest = rest.slice(end + 1);
  }
  return parts.map((part, index) =>
    part.pending ? (
      <mark key={index} className="rounded bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] px-1 text-text-primary">
        {part.text}
      </mark>
    ) : (
      <Fragment key={index}>{part.text}</Fragment>
    )
  );
}

/**
 * Full screen reader for the Terms of Service and the Privacy Policy. It needs no account, so it can be opened from
 * the sign-up form, the age check and Profile alike.
 */
export function LegalDocScreen({ doc, onClose }: { doc: LegalDocId; onClose: () => void }) {
  const { t } = useT();
  const document = getLegalDocument(doc);
  return (
    <div role="dialog" aria-modal="true" aria-label={document.title} className="fixed inset-0 z-[200] flex flex-col bg-[var(--bg-base)] text-text-primary">
      <header className="flex items-center gap-3 border-b border-[var(--glass-1-border)] px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.back")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--glass-1-border)] transition active:scale-95"
        >
          <BackIcon className="h-5 w-5 rtl:rotate-180" />
        </button>
        <h1 className="text-[1.05rem] font-bold leading-tight">{document.title}</h1>
      </header>
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-4" lang="en" dir="ltr">
        <article className="mx-auto flex max-w-2xl flex-col gap-5 text-[0.92rem] leading-relaxed text-text-secondary">
          <p className="text-[0.8rem] text-text-tertiary">
            Version {document.version}. Last updated {document.updated}. This document is in English.
          </p>
          {document.intro.map((paragraph, index) => (
            <p key={index}>{renderText(paragraph)}</p>
          ))}
          {document.sections.map((section) => (
            <section key={section.id} className="flex flex-col gap-2">
              <h2 className="text-[1rem] font-bold text-text-primary">{section.heading}</h2>
              {section.blocks.map((block, index) =>
                block.kind === "p" ? (
                  <p key={index}>{renderText(block.text)}</p>
                ) : (
                  <ul key={index} className="list-disc space-y-1.5 ps-5">
                    {block.items.map((item, itemIndex) => (
                      <li key={itemIndex}>{renderText(item)}</li>
                    ))}
                  </ul>
                )
              )}
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
