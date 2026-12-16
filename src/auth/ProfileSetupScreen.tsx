import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { BackIcon, CheckIcon, ChevronRightIcon, UserIcon } from "../components/icons";
import { SynthiaMark } from "../components/SynthiaMark";
import { useSystemAppearance } from "../theme/ThemeProvider";
import { cleanName, validateSignUpProfile, type Gender } from "../lib/userProfile";
import { useT, formatDate } from "../i18n";
import { useAuth } from "./AuthProvider";

const fieldShell =
  "w-full rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] text-[1rem] text-text-primary shadow-[inset_0_1px_3px_var(--shadow-color)] transition focus-within:ring-2 focus-within:ring-[color-mix(in_srgb,var(--accent)_55%,transparent)]    ";

const labelClass = "px-1 text-[0.72rem] font-bold uppercase tracking-[0.08em] text-text-secondary ";

function daysIn(month: number, year: number): number {
  if (!month) return 31;
  return new Date(year || 2000, month, 0).getDate();
}

function DateSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  children: ReactNode;
}) {
  return (
    <label className={`${fieldShell} relative flex items-center`}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full cursor-pointer appearance-none rounded-2xl bg-transparent py-3.5 ps-4 pe-8 text-[1rem] focus:outline-none dark:[color-scheme:dark] ${
          value ? "" : "text-text-tertiary "
        }`}
      >
        {children}
      </select>
      <ChevronRightIcon className="pointer-events-none absolute end-3 h-4 w-4 rotate-90 rtl:-rotate-90 text-text-tertiary" />
    </label>
  );
}

function GenderGlyph({ kind }: { kind: Gender }) {
  return kind === "male" ? (
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10" cy="14" r="5" />
      <path d="M14 10l6-6M15 4h5v5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="9" r="5" />
      <path d="M12 14v7M9 18h6" />
    </svg>
  );
}

/**
 * Second step of making an account. Shown once, right after the email is
 * verified (and to older accounts that never gave these details).
 */
/** Name, date of birth and gender. Opened from Account details, whenever the person chooses to add them. */
export function ProfileSetupScreen({ onClose }: { onClose?: () => void } = {}) {
  // Part of creating an account, so it also looks like the phone.
  useSystemAppearance();
  const { t, language } = useT();
  const { saveProfile, signOut } = useAuth();
  const [name, setName] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [year, setYear] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const monthNames = useMemo(
    () => Array.from({ length: 12 }, (_, index) => formatDate(new Date(2000, index, 1), { month: "long" })),
    [language]
  );
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => Array.from({ length: 100 }, (_, index) => thisYear - 5 - index), [thisYear]);
  const dayCount = daysIn(Number(month), Number(year));

  const dateOfBirth = month && day && year ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`: "";
  const first = cleanName(name).split(" ")[0] ?? "";
  const ready = validateSignUpProfile({ name, dateOfBirth, gender }) === null;

  function changeMonth(next: string) {
    setMonth(next);
    if (day && Number(day) > daysIn(Number(next), Number(year))) setDay("");
  }

  function changeYear(next: string) {
    setYear(next);
    if (day && Number(day) > daysIn(Number(month), Number(next))) setDay("");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const problem = validateSignUpProfile({ name, dateOfBirth, gender });
    if (problem || !gender) {
      setError(problem ?? t("auth.val.gender"));
      return;
    }
    setError(null);
    setSubmitting(true);
    const { error: saveError } = await saveProfile({ name: cleanName(name), dateOfBirth, gender });
    if (saveError) setError(saveError);
    else onClose?.();
    setSubmitting(false);
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden atmosphere text-text-primary">
      {/* Soft glow behind the card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -start-24 -top-24 h-72 w-72 rounded-full bg-[color-mix(in_srgb,var(--accent)_38%,transparent)] blur-3xl dark:bg-[color-mix(in_srgb,var(--accent)_22%,transparent)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-28 top-1/3 h-72 w-72 rounded-full bg-[color-mix(in_srgb,var(--accent-strong)_22%,transparent)] blur-3xl dark:bg-[color-mix(in_srgb,var(--accent-strong)_26%,transparent)]"
      />

      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.back")}
            className="me-2 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] active:scale-95"
          >
            <BackIcon className="h-5 w-5 rtl:rotate-180" />
          </button>
        )}
        <div className="flex items-center gap-2" aria-label={t("auth.setup.step")}>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--accent)_30%,transparent)] text-text-primary ">
            <CheckIcon className="h-3.5 w-3.5" />
          </span>
          <span className="h-1.5 w-8 rounded-full bg-[var(--accent)]" />
          <span className="h-1.5 w-8 rounded-full bg-[var(--accent-strong)]" />
          <span className="ms-1 text-[0.72rem] font-bold uppercase tracking-[0.08em] text-text-secondary ">{t("auth.setup.step")}</span>
        </div>
      </div>

      <div className="enter-rise relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-5 px-4 pb-8 pt-4">
        <div className="flex flex-col items-start gap-3 px-1">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] border border-[var(--glass-1-border)] shadow-[0_8px_24px_var(--shadow-color)]   ">
            <SynthiaMark className="h-10 w-10" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="text-[1.9rem] font-extrabold leading-[1.1] tracking-tight">
              {first ? t("auth.setup.niceToMeet", { name: first }) : t("auth.setup.getToKnow")}
            </p>
            <p className="text-[0.95rem] leading-snug text-text-secondary ">
              {t("auth.setup.verified")}
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-5 rounded-[2rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-5 shadow-[0_18px_50px_var(--shadow-color)] backdrop-blur   "
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ps-name" className={labelClass}>
              {t("auth.setup.fullName")}
            </label>
            <div className={`${fieldShell} flex items-center gap-3 px-4`}>
              <UserIcon className="h-5 w-5 shrink-0 text-text-tertiary" />
              <input
                id="ps-name"
                type="text"
                required
                autoComplete="name"
                maxLength={40}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t("auth.setup.namePlaceholder")}
                className="min-w-0 flex-1 bg-transparent py-3.5 placeholder:text-text-tertiary focus:outline-none "
              />
              {cleanName(name).length >= 2 && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-strong text-white">
                  <CheckIcon className="h-3 w-3" />
                </span>
              )}
            </div>
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className={`${labelClass} mb-1.5`}>{t("auth.setup.dob")}</legend>
            <div className="grid grid-cols-[1.6fr_1fr_1.2fr] gap-2">
              <DateSelect label={t("auth.setup.month")} value={month} onChange={changeMonth}>
                <option value="" disabled>
                  {t("auth.setup.month")}
                </option>
                {monthNames.map((label, index) => (
                  <option key={index} value={String(index + 1)}>
                    {label}
                  </option>
                ))}
              </DateSelect>
              <DateSelect label={t("auth.setup.day")} value={day} onChange={setDay}>
                <option value="" disabled>
                  {t("auth.setup.day")}
                </option>
                {Array.from({ length: dayCount }, (_, index) => (
                  <option key={index + 1} value={String(index + 1)}>
                    {index + 1}
                  </option>
                ))}
              </DateSelect>
              <DateSelect label={t("auth.setup.year")} value={year} onChange={changeYear}>
                <option value="" disabled>
                  {t("auth.setup.year")}
                </option>
                {years.map((option) => (
                  <option key={option} value={String(option)}>
                    {option}
                  </option>
                ))}
              </DateSelect>
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <span id="ps-gender" className={labelClass}>
              {t("auth.setup.gender")}
            </span>
            <div role="radiogroup" aria-labelledby="ps-gender" className="grid grid-cols-2 gap-2.5">
              {(["male", "female"] as const).map((option) => {
                const selected = gender === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setGender(option)}
                    className={`relative flex flex-col items-center gap-2 rounded-2xl border px-4 py-4 text-[1rem] font-semibold transition duration-fast ease-out active:scale-[0.97] ${
                      selected
                        ? "border-transparent bg-accent-strong text-white shadow-[0_10px_24px_var(--shadow-color)]   "
                        : "border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] text-text-primary   "
                    }`}
                  >
                    <span className={selected ? "text-[var(--accent)]" : "text-text-tertiary"}>
                      <GenderGlyph kind={option} />
                    </span>
                    {option === "male" ? t("auth.setup.male") : t("auth.setup.female")}
                    {selected && (
                      <span className="absolute end-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-text-primary">
                        <CheckIcon className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-[color-mix(in_srgb,#c2412d_10%,transparent)] px-4 py-3 text-[0.85rem] leading-snug text-[#c2412d] dark:text-[#ff8a75]"
            >
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="submit"
              disabled={submitting || !ready}
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-accent-strong px-5 py-4 text-[1rem] font-semibold text-white shadow-[0_10px_24px_var(--shadow-color)] transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40 disabled:shadow-none   "
            >
              {submitting ? t("common.saving") : t("discover.startChatting")}
              {!submitting && <ChevronRightIcon className="h-4 w-4" />}
            </button>
            <p className="px-2 text-center text-[0.75rem] leading-snug text-text-secondary ">
              {t("auth.setup.privacy")}
            </p>
          </div>
        </form>

        {!onClose && (
        <button
          type="button"
          onClick={() => void signOut()}
          className="self-center text-[0.85rem] text-text-secondary underline underline-offset-2 "
        >
          {t("auth.setup.differentAccount")}
        </button>
        )}
      </div>
    </div>
  );
}
