import { useState, type FormEvent } from "react";
import { SynthiaMark } from "../components/SynthiaMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { validateSignUpProfile, type Gender } from "../lib/userProfile";
import { useAuth } from "./AuthProvider";

const inputClass =
  "w-full rounded-full border border-white bg-white/90 px-5 py-3.5 text-[1rem] text-[#0f1b2e] shadow-[inset_0_1px_3px_rgba(15,27,46,0.08)] placeholder:text-[#7b879c] focus:outline-none focus:ring-2 focus:ring-[#0f1b2e]/20 dark:border-white/10 dark:bg-white/[0.07] dark:text-[#e8edf7] dark:shadow-none dark:placeholder:text-[#7f8aa3] dark:focus:ring-white/25";

const labelClass = "px-2 text-[0.75rem] font-semibold text-[#4a566b] dark:text-[#9aa6bd]";

const GENDERS: { value: Gender; label: string }[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
];

function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Second step of making an account. Shown once, right after the email is
 * verified (and to older accounts that never gave these details).
 */
export function ProfileSetupScreen() {
  const { saveProfile, signOut } = useAuth();
  const [name, setName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const problem = validateSignUpProfile({ name, dateOfBirth, gender });
    if (problem || !gender) {
      setError(problem ?? "Choose male or female.");
      return;
    }
    setError(null);
    setSubmitting(true);
    const { error: saveError } = await saveProfile({ name: name.replace(/\s+/g, " ").trim(), dateOfBirth, gender });
    if (saveError) setError(saveError);
    // On success the account updates and the app moves on by itself.
    setSubmitting(false);
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#e6e9f0] text-[#0f1b2e] dark:bg-[#0a101c] dark:text-[#e8edf7]">
      <div className="flex justify-end px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <ThemeToggle className="!h-10 !w-10 bg-white/80 shadow-[0_2px_10px_rgba(15,27,46,0.1)] dark:bg-white/10 dark:shadow-none" />
      </div>

      <div className="enter-rise mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-5 pb-10">
        <div className="flex flex-col gap-2">
          <SynthiaMark className="h-9 w-9" />
          <p className="text-[1.7rem] font-extrabold leading-tight tracking-tight">Tell us about you</p>
          <p className="text-[0.95rem] leading-snug text-[#4a566b] dark:text-[#9aa6bd]">
            Your email is verified. Add a few details so your characters know who they are talking to.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="ps-name" className={labelClass}>
              Full name
            </label>
            <input
              id="ps-name"
              type="text"
              required
              autoComplete="name"
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your full name"
              className={inputClass}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="ps-dob" className={labelClass}>
              Date of birth
            </label>
            <input
              id="ps-dob"
              type="date"
              required
              autoComplete="bday"
              max={todayIso()}
              value={dateOfBirth}
              onChange={(event) => setDateOfBirth(event.target.value)}
              className={`${inputClass} appearance-none dark:[color-scheme:dark]`}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span id="ps-gender" className={labelClass}>
              Gender
            </span>
            <div role="radiogroup" aria-labelledby="ps-gender" className="grid grid-cols-2 gap-2">
              {GENDERS.map((option) => {
                const selected = gender === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setGender(option.value)}
                    className={`rounded-full border px-5 py-3 text-[1rem] font-semibold transition duration-fast ease-out active:scale-[0.98] ${
                      selected
                        ? "border-[#0f1b2e] bg-[#0f1b2e] text-white dark:border-white dark:bg-white dark:text-[#0f1b2e]"
                        : "border-white bg-white/90 text-[#0f1b2e] dark:border-white/10 dark:bg-white/[0.07] dark:text-[#e8edf7]"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {error && <p className="px-1 text-[0.85rem] text-[#c2412d] dark:text-[#ff8a75]">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 flex w-full items-center justify-center rounded-full bg-[#0f1b2e] px-5 py-3.5 text-[1rem] font-semibold text-white shadow-[0_8px_20px_rgba(15,27,46,0.25)] transition duration-fast ease-out active:scale-[0.98] disabled:opacity-60 dark:bg-white dark:text-[#0f1b2e] dark:shadow-none"
          >
            {submitting ? "Saving..." : "Continue"}
          </button>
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
