import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { CheckIcon, ChevronRightIcon, UserIcon } from "../components/icons";
import { SynthiaMark } from "../components/SynthiaMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { cleanName, validateSignUpProfile, type Gender } from "../lib/userProfile";
import { useAuth } from "./AuthProvider";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const fieldShell =
  "w-full rounded-2xl border border-white bg-white/90 text-[1rem] text-[#0f1b2e] shadow-[inset_0_1px_3px_rgba(15,27,46,0.08)] transition focus-within:ring-2 focus-within:ring-[color-mix(in_srgb,var(--sky-400)_55%,transparent)] dark:border-white/10 dark:bg-white/[0.07] dark:text-[#e8edf7] dark:shadow-none";

const labelClass = "px-1 text-[0.72rem] font-bold uppercase tracking-[0.08em] text-[#5a667b] dark:text-[#93a0b8]";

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
        className={`w-full cursor-pointer appearance-none rounded-2xl bg-transparent py-3.5 pl-4 pr-8 text-[1rem] focus:outline-none dark:[color-scheme:dark] ${
          value ? "" : "text-[#7b879c] dark:text-[#7f8aa3]"
        }`}
      >
        {children}
      </select>
      <ChevronRightIcon className="pointer-events-none absolute right-3 h-4 w-4 rotate-90 text-[#7b879c]" />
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
export function ProfileSetupScreen() {
  const { saveProfile, signOut } = useAuth();
  const [name, setName] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [year, setYear] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const thisYear = new Date().getFullYear();
  const years = useMemo(() => Array.from({ length: 100 }, (_, index) => thisYear - 5 - index), [thisYear]);
  const dayCount = daysIn(Number(month), Number(year));

  const dateOfBirth = month && day && year ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "";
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
      setError(problem ?? "Choose male or female.");
      return;
    }
    setError(null);
    setSubmitting(true);
    const { error: saveError } = await saveProfile({ name: cleanName(name), dateOfBirth, gender });
    if (saveError) setError(saveError);
    // On success the account updates and the app moves on by itself.
    setSubmitting(false);
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#e6e9f0] text-[#0f1b2e] dark:bg-[#0a101c] dark:text-[#e8edf7]">
      {/* Soft glow behind the card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[color-mix(in_srgb,var(--sky-400)_38%,transparent)] blur-3xl dark:bg-[color-mix(in_srgb,var(--sky-400)_22%,transparent)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-28 top-1/3 h-72 w-72 rounded-full bg-[color-mix(in_srgb,var(--sky-600)_22%,transparent)] blur-3xl dark:bg-[color-mix(in_srgb,var(--sky-600)_26%,transparent)]"
      />

      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2" aria-label="Step 2 of 2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--sky-400)_30%,transparent)] text-[#0f1b2e] dark:text-white">
            <CheckIcon className="h-3.5 w-3.5" />
          </span>
          <span className="h-1.5 w-8 rounded-full bg-[var(--sky-400)]" />
          <span className="h-1.5 w-8 rounded-full bg-[var(--sky-600)]" />
          <span className="ml-1 text-[0.72rem] font-bold uppercase tracking-[0.08em] text-[#5a667b] dark:text-[#93a0b8]">Step 2 of 2</span>
        </div>
        <ThemeToggle className="!h-10 !w-10 bg-white/80 shadow-[0_2px_10px_rgba(15,27,46,0.1)] dark:bg-white/10 dark:shadow-none" />
      </div>

      <div className="enter-rise relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-5 px-4 pb-8 pt-4">
        <div className="flex flex-col items-start gap-3 px-1">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white bg-white/80 shadow-[0_8px_24px_rgba(15,27,46,0.1)] dark:border-white/10 dark:bg-white/10 dark:shadow-none">
            <SynthiaMark className="h-8 w-8" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="text-[1.9rem] font-extrabold leading-[1.1] tracking-tight">
              {first ? `Nice to meet you, ${first}.` : "Let's get to know you."}
            </p>
            <p className="text-[0.95rem] leading-snug text-[#4a566b] dark:text-[#9aa6bd]">
              Your email is verified. Three quick things and you are in.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-5 rounded-[2rem] border border-white bg-[#f6f7fa]/90 p-5 shadow-[0_18px_50px_rgba(15,27,46,0.12)] backdrop-blur dark:border-white/10 dark:bg-[#131c2e]/90 dark:shadow-none"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ps-name" className={labelClass}>
              Full name
            </label>
            <div className={`${fieldShell} flex items-center gap-3 px-4`}>
              <UserIcon className="h-5 w-5 shrink-0 text-[#7b879c]" />
              <input
                id="ps-name"
                type="text"
                required
                autoComplete="name"
                maxLength={40}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="What should we call you?"
                className="min-w-0 flex-1 bg-transparent py-3.5 placeholder:text-[#7b879c] focus:outline-none dark:placeholder:text-[#7f8aa3]"
              />
              {cleanName(name).length >= 2 && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--sky-400)] text-white">
                  <CheckIcon className="h-3 w-3" />
                </span>
              )}
            </div>
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className={`${labelClass} mb-1.5`}>Date of birth</legend>
            <div className="grid grid-cols-[1.6fr_1fr_1.2fr] gap-2">
              <DateSelect label="Month" value={month} onChange={changeMonth}>
                <option value="" disabled>
                  Month
                </option>
                {MONTHS.map((label, index) => (
                  <option key={label} value={String(index + 1)}>
                    {label}
                  </option>
                ))}
              </DateSelect>
              <DateSelect label="Day" value={day} onChange={setDay}>
                <option value="" disabled>
                  Day
                </option>
                {Array.from({ length: dayCount }, (_, index) => (
                  <option key={index + 1} value={String(index + 1)}>
                    {index + 1}
                  </option>
                ))}
              </DateSelect>
              <DateSelect label="Year" value={year} onChange={changeYear}>
                <option value="" disabled>
                  Year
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
              Gender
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
                        ? "border-transparent bg-[#0f1b2e] text-white shadow-[0_10px_24px_rgba(15,27,46,0.28)] dark:bg-white dark:text-[#0f1b2e] dark:shadow-none"
                        : "border-white bg-white/90 text-[#0f1b2e] dark:border-white/10 dark:bg-white/[0.07] dark:text-[#e8edf7]"
                    }`}
                  >
                    <span className={selected ? "text-[var(--sky-400)] dark:text-[var(--sky-600)]" : "text-[#7b879c]"}>
                      <GenderGlyph kind={option} />
                    </span>
                    {option === "male" ? "Male" : "Female"}
                    {selected && (
                      <span className="absolute right-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--sky-400)] text-[#0f1b2e]">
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
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-[#0f1b2e] px-5 py-4 text-[1rem] font-semibold text-white shadow-[0_10px_24px_rgba(15,27,46,0.28)] transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40 disabled:shadow-none dark:bg-white dark:text-[#0f1b2e] dark:shadow-none"
            >
              {submitting ? "Saving..." : "Start chatting"}
              {!submitting && <ChevronRightIcon className="h-4 w-4" />}
            </button>
            <p className="px-2 text-center text-[0.75rem] leading-snug text-[#5a667b] dark:text-[#93a0b8]">
              Characters use your name and pronouns. They never see your date of birth, only whether you are an adult.
            </p>
          </div>
        </form>

        <button
          type="button"
          onClick={() => void signOut()}
          className="self-center text-[0.85rem] text-[#4a566b] underline underline-offset-2 dark:text-[#9aa6bd]"
        >
          Use a different account
        </button>
      </div>
    </div>
  );
}
