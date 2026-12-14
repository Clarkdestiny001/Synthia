import { useState } from "react";
import { CheckIcon } from "../../components/icons";
import { LANGUAGES, useT, type LanguageCode } from "../../i18n";
import { Section } from "./ui";

/** The app language page. A tap applies the language straight away and the tick moves to it. */
export function LanguagePage() {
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
  }

  return (
    <>
      <Section>
        <ul role="radiogroup" aria-label={t("language.title")} className="flex flex-col divide-y divide-[var(--glass-1-border)]">
          {LANGUAGES.map((item) => {
            const selected = item.code === language;
            return (
              <li key={item.code}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => void choose(item.code)}
                  className={`flex min-h-[3.25rem] w-full items-center gap-3 px-4 py-2.5 text-start active:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] ${
                    selected ? "bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]" : ""
                  }`}
                >
                  {/* The language's own name, in its own script, so people can always find theirs. */}
                  <span lang={item.code} className="min-w-0 flex-1 truncate text-start text-body font-medium text-text-primary">
                    <bdi dir={item.dir}>{item.name}</bdi>
                  </span>
                  {busy === item.code ? (
                    <span className="text-[0.8rem] text-text-tertiary">{t("common.loading")}</span>
                  ) : (
                    <span className="shrink-0 text-[0.8rem] text-text-tertiary" dir="ltr">
                      {item.code !== "en" ? item.englishName : ""}
                    </span>
                  )}
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                    {selected && <CheckIcon className="h-4 w-4 text-accent" />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Section>
      {error && (
        <p role="alert" className="px-2 text-[0.85rem] text-coral">
          {error}
        </p>
      )}
    </>
  );
}
