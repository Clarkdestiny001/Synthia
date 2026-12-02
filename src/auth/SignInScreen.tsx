import { useState, type FormEvent } from "react";
import { SynthiaMark } from "../components/SynthiaMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { BackIcon, MailIcon } from "../components/icons";
import { validateSignUpProfile, type Gender } from "../lib/userProfile";
import { useAuth } from "./AuthProvider";

interface SignInScreenProps {
  onBack: () => void;
}

type Mode = "signin" | "signup";
type View = "landing" | "form";

// The big picture in the middle of the page. This is placeholder art in the
// public folder. To use your own picture, put it in the "public" folder
// (for example public/login-hero.jpg) and change this one line.
const HERO_SRC = "/login-hero.svg";

const inputClass =
  "w-full rounded-full border border-white bg-white/90 px-5 py-3.5 text-[1rem] text-[#0f1b2e] shadow-[inset_0_1px_3px_rgba(15,27,46,0.08)] placeholder:text-[#7b879c] focus:outline-none focus:ring-2 focus:ring-[#0f1b2e]/20 dark:border-white/10 dark:bg-white/[0.07] dark:text-[#e8edf7] dark:shadow-none dark:placeholder:text-[#7f8aa3] dark:focus:ring-white/25";

const labelClass = "px-2 text-[0.75rem] font-semibold text-[#4a566b] dark:text-[#9aa6bd]";

const darkButton =
  "flex w-full items-center justify-center gap-2.5 rounded-full bg-[#0f1b2e] px-5 py-3.5 text-[1rem] font-semibold text-white shadow-[0_8px_20px_rgba(15,27,46,0.25)] transition duration-fast ease-out active:scale-[0.98] disabled:opacity-60 dark:bg-white dark:text-[#0f1b2e] dark:shadow-none";

const lightButton =
  "flex w-full items-center justify-center gap-2.5 rounded-full border border-white bg-white/90 px-5 py-3.5 text-[1rem] font-semibold text-[#0f1b2e] shadow-[0_4px_14px_rgba(15,27,46,0.08)] transition duration-fast ease-out active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.07] dark:text-[#e8edf7] dark:shadow-none";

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

export function SignInScreen({ onBack }: SignInScreenProps) {
  const { signInWithEmail, signInWithPassword, signUpWithPassword } = useAuth();

  const [view, setView] = useState<View>("landing");
  const [mode, setMode] = useState<Mode>("signup");
  const [name, setName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const [confirmationRequired, setConfirmationRequired] = useState(false);

  function openForm(next: Mode) {
    setMode(next);
    setError(null);
    setPassword("");
    setView("form");
  }

  async function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) return;

    if (mode === "signup") {
      const problem = validateSignUpProfile({ name, dateOfBirth, gender });
      if (problem) {
        setError(problem);
        return;
      }
    }

    setError(null);
    setSubmitting(true);

    if (mode === "signin") {
      const { error: signInError } = await signInWithPassword(trimmedEmail, password);
      if (signInError) setError(signInError);
      // On success, the auth session updates and the app navigates away from this screen.
    } else {
      const { error: signUpError, needsConfirmation } = await signUpWithPassword(trimmedEmail, password, {
        name,
        dateOfBirth,
        gender: gender as Gender,
      });
      if (signUpError) setError(signUpError);
      else if (needsConfirmation) setConfirmationRequired(true);
    }

    setSubmitting(false);
  }

  async function handleMagicLink() {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter your email first.");
      return;
    }

    setError(null);
    setSubmitting(true);
    const { error: magicLinkError } = await signInWithEmail(trimmedEmail);
    if (magicLinkError) setError(magicLinkError);
    else setMagicLinkSent(true);
    setSubmitting(false);
  }

  const showConfirmationMessage = magicLinkSent || confirmationRequired;

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#e6e9f0] text-[#0f1b2e] dark:bg-[#0a101c] dark:text-[#e8edf7]">
      <button
        type="button"
        onClick={view === "form" && !showConfirmationMessage ? () => setView("landing") : onBack}
        aria-label="Back"
        className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/80 shadow-[0_2px_10px_rgba(15,27,46,0.1)] active:scale-95 dark:bg-white/10 dark:shadow-none"
      >
        <BackIcon className="h-5 w-5" />
      </button>
      <ThemeToggle className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 !h-10 !w-10 bg-white/80 shadow-[0_2px_10px_rgba(15,27,46,0.1)] dark:bg-white/10 dark:shadow-none" />

      {/* Wordmark and picture */}
      <div className="flex flex-1 flex-col items-center justify-start px-4 pt-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))]">
        <p
          aria-hidden="true"
          className="select-none text-[clamp(3.2rem,17vw,5.5rem)] font-black leading-none tracking-tighter text-white [text-shadow:0_2px_0_rgba(15,27,46,0.06)] dark:text-white/10 dark:[text-shadow:none]"
        >
          SYNTHIA
        </p>
        <img
          src={HERO_SRC}
          alt=""
          className={`mt-2 w-full max-w-sm object-contain transition-all duration-300 ${
            view === "form" ? "max-h-28 opacity-90" : "max-h-72"
          }`}
        />
      </div>

      {/* Card */}
      <div className="enter-rise mx-3 mb-3 flex flex-col gap-4 rounded-[2rem] border border-white bg-[#f6f7fa] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-6px_30px_rgba(15,27,46,0.08)] dark:border-white/10 dark:bg-[#131c2e] dark:shadow-none">
        <SynthiaMark className="h-9 w-9" />

        {view === "landing" ? (
          <>
            <div className="flex flex-col gap-1.5">
              <p className="text-[1.6rem] font-extrabold leading-tight tracking-tight">Got a problem? Ask Synthia.</p>
              <p className="text-[0.95rem] leading-snug text-[#4a566b] dark:text-[#9aa6bd]">
                Chat with characters who remember you, and make them act the way you like.
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <button type="button" onClick={() => openForm("signup")} className={darkButton}>
                <MailIcon className="h-5 w-5" />
                Sign up with email
              </button>
              <button type="button" onClick={() => openForm("signin")} className={lightButton}>
                I already have an account
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <p className="text-[1.5rem] font-extrabold leading-tight tracking-tight">
                {showConfirmationMessage
                  ? "Almost there"
                  : mode === "signin"
                  ? "Welcome back"
                  : "Create your account"}
              </p>
              {!showConfirmationMessage && (
                <p className="text-[0.95rem] text-[#4a566b] dark:text-[#9aa6bd]">
                  {mode === "signin" ? "Use your email and password, or a sign-in link." : "Tell us a bit about you so your characters can get to know you."}
                </p>
              )}
            </div>

            {magicLinkSent ? (
              <p className="text-[0.95rem] text-[#4a566b] dark:text-[#9aa6bd]">
                Check <span className="font-semibold text-[#0f1b2e] dark:text-white">{email}</span> for a sign-in link.
              </p>
            ) : confirmationRequired ? (
              <p className="text-[0.95rem] text-[#4a566b] dark:text-[#9aa6bd]">
                We sent a confirmation link to <span className="font-semibold text-[#0f1b2e] dark:text-white">{email}</span>. Open it to
                finish creating your account.
              </p>
            ) : (
              <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-2.5">
                {mode === "signup" && (
                  <>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="su-name" className={labelClass}>
                        Your name
                      </label>
                      <input
                        id="su-name"
                        type="text"
                        required
                        autoComplete="given-name"
                        maxLength={40}
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="What should they call you?"
                        className={inputClass}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="su-dob" className={labelClass}>
                        Date of birth
                      </label>
                      <input
                        id="su-dob"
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
                      <span id="su-gender" className={labelClass}>
                        I am
                      </span>
                      <div role="radiogroup" aria-labelledby="su-gender" className="grid grid-cols-2 gap-2">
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
                  </>
                )}
                <input
                  type="email"
                  required
                  autoComplete="email"
                  aria-label="Email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Email"
                  className={inputClass}
                />
                <input
                  type="password"
                  required
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  aria-label="Password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password"
                  className={inputClass}
                />
                <button type="submit" disabled={submitting} className={darkButton}>
                  {submitting
                    ? mode === "signin"
                      ? "Signing in..."
                      : "Creating account..."
                    : mode === "signin"
                    ? "Sign in"
                    : "Create account"}
                </button>

                {error && <p className="px-1 text-[0.85rem] text-[#c2412d] dark:text-[#ff8a75]">{error}</p>}

                <div className="flex items-center justify-between gap-3 px-1 pt-1 text-[0.85rem]">
                  <button
                    type="button"
                    onClick={() => openForm(mode === "signin" ? "signup" : "signin")}
                    className="font-semibold text-[#0f1b2e] dark:text-white"
                  >
                    {mode === "signin" ? "Create an account" : "I have an account"}
                  </button>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={handleMagicLink}
                      disabled={submitting}
                      className="text-[#4a566b] dark:text-[#9aa6bd] underline underline-offset-2"
                    >
                      Email me a link
                    </button>
                  )}
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
