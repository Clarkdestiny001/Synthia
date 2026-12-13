import { useState } from "react";
import { LANGUAGES, useT, type LanguageCode } from "../i18n";
import { CheckIcon, CloseIcon } from "./icons";

/** A small bottom sheet to pick the app language. The change applies the moment a language is tapped. */
export function LanguageSheet({ onClose }: { onClose: () => void }) {
  const { t, language, setLanguage } = useT();
  const [busy, setBusy] = useState<LanguageCode | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(code: LanguageCode) {
    if (code === language || busy) return;
    setBusy(code);
    setError(null);
    const result = await setLanguage(code);
    setBusy(null);
    // The language is already switched. An error here only means it couldn't be saved to the account.
    if (result.error) setError(result.error);
    else onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label={t("common.close")} onClick={onClose} className="absolute inset-0 cursor-default bg-black/50" />
      <div
        role="dialog"
        aria-label={t("language.title")}
        className="enter-rise relative flex max-h-[88dvh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <div className="flex items-center gap-2">
          <p className="flex-1 text-body font-semibold text-text-primary">{t("language.title")}</p>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary active:scale-95">
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
        <p className="text-[0.85rem] leading-snug text-text-tertiary">{t("language.hint")}</p>
        <ul role="radiogroup" aria-label={t("language.title")} className="flex flex-col gap-2">
          {LANGUAGES.map((item) => {
            const selected = item.code === language;
            return (
              <li key={item.code}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => void choose(item.code)}
                  className={`flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-start active:scale-[0.99] ${
                    selected ? "border-accent bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]" : "border-[var(--glass-1-border)]"
                  }`}
                >
                  {/* The language's own name, in its own script and direction, so people can always find theirs. */}
                  <span lang={item.code} dir={item.dir} className="min-w-0 flex-1 truncate text-body font-medium text-text-primary">
                    {item.name}
                  </span>
                  {busy === item.code ? (
                    <span className="text-[0.8rem] text-text-tertiary">{t("common.loading")}</span>
                  ) : (
                    <span className="shrink-0 text-[0.8rem] text-text-tertiary" dir="ltr">
                      {item.code !== "en" ? item.englishName : ""}
                    </span>
                  )}
                  {selected && <CheckIcon className="h-4 w-4 shrink-0 text-accent" />}
                </button>
              </li>
            );
          })}
        </ul>
        {error && (
          <p role="alert" className="text-[0.85rem] text-coral">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
