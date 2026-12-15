import { useEffect, useState, type FormEvent } from "react";
import { authStepOf, goBack, pushAuthEntry, replaceAuthStep } from "../navigation/appHistory";
import { SynthiaMark } from "../components/SynthiaMark";
import { useSystemAppearance } from "../theme/ThemeProvider";
import { BackIcon, MailIcon } from "../components/icons";
import { useT } from "../i18n";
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

const EMAIL_MARK = "\u0001";

/** Puts the email (bold, always left to right) where the translated sentence has {email}. */
function withEmail(text: string, email: string) {
  const [before, after = ""] = text.split(EMAIL_MARK);
  return (
    <>
      {before}
      <span dir="ltr" className="font-semibold text-text-primary ">
        {email}
      </span>
      {after}
    </>
  );
}

export function SignInScreen({ onBack }: SignInScreenProps) {
  // Sign-in and sign-up always look like the phone, whatever Light or Dark the person chose inside the app.
  useSystemAppearance();
  const { t } = useT();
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
    const step = next === "signup" ? "signup" : "signin";
    if (view === "form") replaceAuthStep(step);
    else pushAuthEntry(step);
  }

  // The phone's back action and the edge swipe walk the sign-in steps through the browser history, one step each.
  useEffect(() => {
    function syncWithHistory() {
      const step = authStepOf();
      if (step) {
        setMode(step === "signup" ? "signup" : "signin");
        setView("form");
      } else {
        setView("landing");
        setMagicLinkSent(false);
        setConfirmationRequired(false);
        setError(null);
      }
    }
    window.addEventListener("popstate", syncWithHistory);
    return () => window.removeEventListener("popstate", syncWithHistory);
  }, []);

  /** The on-screen back arrow does exactly what the phone's back action does. */
  function stepBack() {
    if (view === "form") {
      if (authStepOf()) goBack(window.location.pathname);
      else setView("landing");
      return;
    }
    onBack();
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
      setError(t("auth.enterEmailFirst"));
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
    else setNote(t("auth.sentAgain"));
    setSubmitting(false);
  }

  const showConfirmationMessage = magicLinkSent || confirmationRequired;

  return (
    <div className="relative flex min-h-dvh flex-col atmosphere text-text-primary md:grid md:grid-cols-2">
      <button
        type="button"
        onClick={stepBack}
        aria-label={t("common.back")}
        className="absolute start-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--glass-1-bg-fallback)] border border-[var(--glass-1-border)] active:scale-95"
      >
        <BackIcon className="h-5 w-5" />
      </button>

      {/* Picture: Synthia herself. Across the top on a phone, down the left half on a wide screen. */}
      <div
        className={`relative shrink-0 overflow-hidden transition-[height] duration-500 md:h-auto md:min-h-dvh ${
          view === "form" ? "h-[24dvh]" : "h-[48dvh]"
        }`}
      >
        <img
          src={HERO_SRC}
          alt=""
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 h-full w-full select-none object-cover transition-[object-position] duration-500 [mask-image:linear-gradient(to_bottom,black_62%,transparent)] md:[mask-image:none] dark:[filter:brightness(0.6)_saturate(1.05)] ${
            view === "form" ? "object-[50%_30%]" : "object-[50%_14%]"
          }`}
        />
      </div>

      {/* The page itself: no card, the form sits directly on the screen. */}
      <div className="flex flex-1 flex-col justify-start px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-2 md:justify-center md:px-12 md:py-12">
      <div className="enter-rise mx-auto flex w-full max-w-sm flex-col gap-5">
        <SynthiaMark className="h-9 w-9" />

        {view === "landing" ? (
          <>
            <div className="flex flex-col gap-1.5">
              <p className="text-[1.6rem] font-extrabold leading-tight tracking-tight">{t("auth.landing.title")}</p>
              <p className="text-[0.95rem] leading-snug text-text-secondary ">
                {t("auth.landing.subtitle")}
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <button type="button" onClick={() => openForm("signup")} className={darkButton}>
                <MailIcon className="h-5 w-5" />
                {t("auth.signUpWithEmail")}
              </button>
              <button type="button" onClick={() => openForm("signin")} className={lightButton}>
                {t("auth.haveAccountCta")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <p className="text-[1.5rem] font-extrabold leading-tight tracking-tight">
                {showConfirmationMessage
                  ? t("auth.almostThere")
                  : mode === "signin"
                  ? t("auth.welcomeBack")
                  : t("auth.createYourAccount")}
              </p>
              {!showConfirmationMessage && (
                <p className="text-[0.95rem] text-text-secondary ">
                  {mode === "signin" ? t("auth.hint.signin") : t("auth.hint.signup")}
                </p>
              )}
            </div>

            {magicLinkSent ? (
              <p className="text-[0.95rem] text-text-secondary ">
                {withEmail(t("auth.checkLink", { email: EMAIL_MARK }), email)}
              </p>
            ) : confirmationRequired ? (
              <div className="flex flex-col gap-3">
                <p className="text-[0.95rem] text-text-secondary ">
                  {withEmail(t("auth.confirmSent", { email: EMAIL_MARK }), email)}
                </p>
                <button type="button" onClick={() => void handleVerified()} disabled={submitting} className={darkButton}>
                  {submitting ? t("auth.checking") : t("auth.verifiedCta")}
                </button>
                <button type="button" onClick={() => void handleResend()} disabled={submitting} className={lightButton}>
                  {t("auth.resend")}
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
                  aria-label={t("auth.email")}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder={t("auth.email")}
                  className={inputClass}
                />
                <input
                  type="password"
                  required
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  aria-label={t("auth.password")}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={t("auth.password")}
                  className={inputClass}
                />
                <button type="submit" disabled={submitting} className={darkButton}>
                  {submitting
                    ? mode === "signin"
                      ? t("auth.signingIn")
                      : t("auth.creatingAccount")
                    : mode === "signin"
                    ? t("auth.signIn")
                    : t("auth.createAccount")}
                </button>

                {error && <p className="px-1 text-[0.85rem] text-[#c2412d] dark:text-[#ff8a75]">{error}</p>}

                <div className="flex items-center justify-between gap-3 px-1 pt-1 text-[0.85rem]">
                  <button
                    type="button"
                    onClick={() => openForm(mode === "signin" ? "signup" : "signin")}
                    className="font-semibold text-text-primary "
                  >
                    {mode === "signin" ? t("auth.switchToSignup") : t("auth.switchToSignin")}
                  </button>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={handleMagicLink}
                      disabled={submitting}
                      className="text-text-secondary  underline underline-offset-2"
                    >
                      {t("auth.emailMeLink")}
                    </button>
                  )}
                </div>
              </form>
            )}
          </>
        )}
      </div>
      </div>
    </div>
  );
}
