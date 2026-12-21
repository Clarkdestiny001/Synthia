import type { ReplySource } from "../lib/replySources";
import { GlobeIcon } from "./icons";
import { useT } from "../i18n";

/** The site name shown above a title. Gemini links go through a Google redirect, so there the title is all we know. */
function siteOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host.includes("vertexaisearch") ? null : host;
  } catch {
    return null;
  }
}

/** Every source a live lookup used, opened on purpose from the Sources button under a reply. */
export function SourcesSheet({ sources, onClose }: { sources: ReplySource[]; onClose: () => void }) {
  const { t } = useT();
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center">
      <button type="button" aria-label={t("common.close")} onClick={onClose} className="absolute inset-0 cursor-default bg-black/25" />
      <div
        role="dialog"
        aria-label={t("chat.sources")}
        data-testid="sources-sheet"
        className="enter-rise relative flex max-h-[82dvh] w-full max-w-xl flex-col gap-1 rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <div className="flex items-center gap-2 pb-2">
          <p className="min-w-0 flex-1 text-body font-semibold text-text-primary">{t("chat.sources")}</p>
          <button type="button" onClick={onClose} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary active:scale-95">
            {t("common.close")}
          </button>
        </div>
        <ul className="flex min-h-0 flex-col overflow-y-auto">
          {sources.map((source) => {
            const site = siteOf(source.url);
            return (
              <li key={source.url} className="min-w-0 border-t border-[var(--glass-1-border)] first:border-t-0">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  dir="auto"
                  className="flex min-w-0 items-start gap-3 py-3 active:opacity-70"
                >
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--glass-1-bg-fallback)] text-text-secondary">
                    <GlobeIcon className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    {site && <span className="break-words text-caption text-text-tertiary">{site}</span>}
                    <span className="break-words text-body font-medium text-text-primary">{source.title}</span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
