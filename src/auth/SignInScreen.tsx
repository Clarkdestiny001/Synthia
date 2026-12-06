import { useState, type FormEvent } from "react";
import { SynthiaMark } from "../components/SynthiaMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { BackIcon, MailIcon } from "../components/icons";
import { useAuth } from "./AuthProvider";

interface SignInScreenProps {
  onBack: () => void;
}

type Mode = "signin" | "signup";
type View = "landing" | "form";

// The big picture in the middle of the page. This is placeholder art in the
// public folder. To use your own picture, put it in the "public" folder
// (for example public/login-hero.jpg) and change this one line.
const HERO_SRC = "/synthia-login.webp";

const inputClass =
  "w-full rounded-full border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] px-5 py-3.5 text-[1rem] text-text-primary shadow-[inset_0_1px_3px_var(--shadow-color)] placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--accent)_45%,transparent)]      ";

const darkButton =
  "flex w-full items-center justify-center gap-2.5 rounded-full bg-accent-strong px-5 py-3.5 text-[1rem] font-semibold text-white shadow-[0_8px_20px_var(--shadow-color)] transition duration-fast ease-out active:scale-[0.98] disabled:opacity-60   ";

const lightButton =
  "flex w-full items-center justify-center gap-2.5 rounded-full border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] px-5 py-3.5 text-[1rem] font-semibold text-text-primary shadow-[0_4px_14px_var(--shadow-color)] transition duration-fast ease-out active:scale-[0.98]    ";

export function SignInScreen({ onBack }: SignInScreenProps) {
  const { signInWithEmail, signInWithPassword, signUpWithPassword, resendConfirmation } = useAuth();

  const [view, setView] = useState<View>("landing");
  const [mode, setMode] = useState<Mode>("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const [confirmationRequired, setConfirmationRequired] = useState(false);
  const [note, setNote] = useState<string | null>(null);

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

    setError(null);
    setSubmitting(true);

    if (mode === "signin") {
      const { error: signInError } = await signInWithPassword(trimmedEmail, password);
      if (signInError) setError(signInError);
      // On success, the auth session updates and the app navigates away from this screen.
    } else {
      const { error: signUpError, needsConfirmation } = await signUpWithPassword(trimmedEmail, password);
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

  /** After the email link is opened (maybe on another page or device), sign in here. */
  async function handleVerified() {
    setError(null);
    setNote(null);
    setSubmitting(true);
    const { error: signInError } = await signInWithPassword(email.trim(), password);
    if (signInError) setError(signInError);
    // On success the session updates and the app moves on to the next page.
    setSubmitting(false);
  }

  async function handleResend() {
    setError(null);
    setNote(null);
    setSubmitting(true);
    const { error: resendError } = await resendConfirmation(email.trim());
    if (resendError) setError(resendError);
    else setNote("Sent again. Check your inbox and your spam folder.");
    setSubmitting(false);
  }

  const showConfirmationMessage = magicLinkSent || confirmationRequired;

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden atmosphere text-text-primary">
      <button
        type="button"
        onClick={view === "form" && !showConfirmationMessage ? () => setView("landing") : onBack}
        aria-label="Back"
        className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--glass-1-bg-fallback)] border border-[var(--glass-1-border)] shadow-[0_2px_10px_var(--shadow-color)] active:scale-95  "
      >
        <BackIcon className="h-5 w-5" />
      </button>
      <ThemeToggle className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 !h-10 !w-10 bg-[var(--glass-1-bg-fallback)] border border-[var(--glass-1-border)] shadow-[0_2px_10px_var(--shadow-color)]  " />

      {/* Picture: Synthia herself. It fades into the page so the card sits on top of it. */}
      <img
        src={HERO_SRC}
        alt=""
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 w-full select-none object-cover transition-[height,object-position] duration-500 [mask-image:linear-gradient(to_bottom,black_62%,transparent)] dark:[filter:brightness(0.6)_saturate(1.05)] ${
          view === "form" ? "h-[36dvh] object-[50%_34%]" : "h-[68dvh] object-[50%_14%]"
        }`}
      />
      <div className="flex-1" />

      {/* Card */}
      <div className="enter-rise mx-3 mb-3 flex flex-col gap-4 rounded-[2rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-6px_30px_var(--shadow-color)]   ">
        <SynthiaMark className="h-9 w-9" />

        {view === "landing" ? (
          <>
            <div className="flex flex-col gap-1.5">
              <p className="text-[1.6rem] font-extrabold leading-tight tracking-tight">Got a problem? Ask Synthia.</p>
              <p className="text-[0.95rem] leading-snug text-text-secondary ">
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
                <p className="text-[0.95rem] text-text-secondary ">
                  {mode === "signin" ? "Use your email and password, or a sign-in link." : "Just an email and a password. You will add your details after you verify."}
                </p>
              )}
            </div>

            {magicLinkSent ? (
              <p className="text-[0.95rem] text-text-secondary ">
                Check <span className="font-semibold text-text-primary ">{email}</span> for a sign-in link.
              </p>
            ) : confirmationRequired ? (
              <div className="flex flex-col gap-3">
                <p className="text-[0.95rem] text-text-secondary ">
                  We sent a confirmation link to <span className="font-semibold text-text-primary ">{email}</span>. Open it,
                  then come back here and tap the button below. Check your spam folder if you can't see it.
                </p>
                <button type="button" onClick={() => void handleVerified()} disabled={submitting} className={darkButton}>
                  {submitting ? "Checking..." : "I've verified my email"}
                </button>
                <button type="button" onClick={() => void handleResend()} disabled={submitting} className={lightButton}>
                  Send the email again
                </button>
                {note && <p className="px-1 text-[0.85rem] text-text-secondary ">{note}</p>}
                {error && <p className="px-1 text-[0.85rem] text-[#c2412d] dark:text-[#ff8a75]">{error}</p>}
              </div>
            ) : (
              <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-2.5">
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
                    className="font-semibold text-text-primary "
                  >
                    {mode === "signin" ? "Create an account" : "I have an account"}
                  </button>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={handleMagicLink}
                      disabled={submitting}
                      className="text-text-secondary  underline underline-offset-2"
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
