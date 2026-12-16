import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { authStepOf, goBack, pushAuthEntry, replaceAuthStep } from "../navigation/appHistory";
import { BackIcon, CheckIcon } from "../components/icons";
import { useT } from "../i18n";
import { useAuth } from "./AuthProvider";
import { AuthShell, LogoTile, OpeningEnvelope, softEdges } from "./AuthParts";
import { AppleIcon, EyeIcon, GoogleIcon, LockOutlineIcon, MailOutlineIcon } from "./authIcons";

interface SignInScreenProps {
  onBack: () => void;
}

type Mode = "signin" | "signup";
type View = "form" | "verify" | "magic" | "expired";

const POLL_MS = 5000;
const MAX_POLLS = 40;
const RESEND_WAIT = 30;

const fieldClass =
  "h-11 w-full rounded-full border border-[#5b4fd0]/60 bg-[#0d0f4d]/70 ps-11 pe-4 text-[0.95rem] text-white placeholder:text-[#8d8ac4] transition focus:border-[#a58bff] focus:outline-none focus:ring-2 focus:ring-[#8b6cff]/40";

const primaryButton =
  "flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-b from-[#7b4dff] to-[#5a2ee0] px-6 text-[0.95rem] font-semibold text-white shadow-[0_8px_22px_rgba(106,64,240,0.5)] ring-1 ring-white/15 transition active:scale-[0.98] disabled:opacity-60";

const socialButton =
  "flex h-11 w-full items-center justify-center gap-2.5 rounded-full bg-white px-5 text-[0.95rem] font-semibold text-[#15153f] shadow-[0_4px_16px_rgba(0,0,0,0.28)] transition active:scale-[0.98] disabled:opacity-60";

const errorClass = "px-1 text-center text-[0.85rem] leading-snug text-[#ff9d8a]";

const EMAIL_MARK = "\u0001";

/** Puts the email (bold, always left to right) where the translated sentence has {email}. */
function withEmail(text: string, email: string): ReactNode {
  const [before, after = ""] = text.split(EMAIL_MARK);
  return (
    <>
      {before}
      <span dir="ltr" className="font-semibold text-white">
        {email}
      </span>
      {after}
    </>
  );
}

function Field({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-[#a9a5e6]">{icon}</span>
      {children}
    </div>
  );
}

export function SignInScreen({ onBack }: SignInScreenProps) {
  const { t } = useT();
  const {
    signInWithEmail,
    signInWithPassword,
    signUpWithPassword,
    signInWithProvider,
    resendConfirmation,
    checkVerified,
    pendingEmail,
    linkError,
    clearLinkError,
  } = useAuth();

  const [view, setView] = useState<View>(() =>
    linkError ? "expired" : authStepOf() === "verify" && pendingEmail ? "verify" : "form"
  );
  const [mode, setMode] = useState<Mode>(() => (authStepOf() === "signin" ? "signin" : "signup"));
  const [email, setEmail] = useState(pendingEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [provider, setProvider] = useState<"apple" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const viewRef = useRef(view);
  viewRef.current = view;
  const pendingRef = useRef(pendingEmail);
  pendingRef.current = pendingEmail;
  const magicRef = useRef(false);
  const checking = useRef(false);

  useEffect(() => {
    if (linkError) setView("expired");
  }, [linkError]);

  // The phone's back action and the edge swipe walk these steps through the browser history, one step each.
  useEffect(() => {
    function syncWithHistory() {
      const step = authStepOf();
      setError(null);
      setNote(null);
      if (viewRef.current === "expired") return;
      if (step === "verify") {
        setView(magicRef.current ? "magic" : pendingRef.current ? "verify" : "form");
        return;
      }
      setMode(step === "signin" ? "signin" : "signup");
      setView("form");
    }
    window.addEventListener("popstate", syncWithHistory);
    return () => window.removeEventListener("popstate", syncWithHistory);
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const verifyEmail = email.trim() || pendingEmail;

  /** Asks whether the account is verified yet. A quiet check never shows an error. */
  const runCheck = useCallback(
    async (quiet: boolean) => {
      if (checking.current) return;
      checking.current = true;
      if (!quiet) {
        setError(null);
        setNote(null);
        setSubmitting(true);
      }
      const result = await checkVerified(verifyEmail, password);
      checking.current = false;
      if (!quiet) {
        setSubmitting(false);
        if (!result.verified) setError(result.error);
      }
      // When verified, the account is signed in and the app swaps this page for the welcome page.
    },
    [checkVerified, verifyEmail, password]
  );

  // While waiting: look again every few seconds (covers a link opened in another browser) and the moment the tab is back in view.
  useEffect(() => {
    if (view !== "verify") return;
    let polls = 0;
    const id = window.setInterval(() => {
      if (document.hidden || polls >= MAX_POLLS) return;
      polls += 1;
      void runCheck(true);
    }, POLL_MS);
    function onVisible() {
      if (!document.hidden) void runCheck(true);
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [view, runCheck]);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setPassword("");
    replaceAuthStep(next);
  }

  function openVerify(isMagic: boolean) {
    magicRef.current = isMagic;
    setCooldown(RESEND_WAIT);
    pushAuthEntry("verify");
    setView(isMagic ? "magic" : "verify");
  }

  /** The on-screen back arrow does exactly what the phone's back action does. */
  function stepBack() {
    if (view === "verify" || view === "magic") {
      if (authStepOf() === "verify") goBack(window.location.pathname);
      else setView("form");
      return;
    }
    if (view === "expired") clearLinkError();
    onBack();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password || submitting) return;
    setError(null);
    setSubmitting(true);
    if (mode === "signin") {
      const { error: signInError } = await signInWithPassword(trimmedEmail, password);
      if (signInError) setError(signInError);
      // On success the session updates and the app moves on.
    } else {
      const { error: signUpError, needsConfirmation } = await signUpWithPassword(trimmedEmail, password);
      if (signUpError) setError(signUpError);
      else if (needsConfirmation) openVerify(false);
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
    const { error: magicError } = await signInWithEmail(trimmedEmail);
    if (magicError) setError(magicError);
    else openVerify(true);
    setSubmitting(false);
  }

  async function handleProvider(next: "apple" | "google") {
    if (provider) return;
    setError(null);
    setProvider(next);
    const { error: providerError } = await signInWithProvider(next);
    // Without a problem the page is already on its way to the provider.
    if (providerError) {
      setError(providerError);
      setProvider(null);
    }
  }

  async function handleResend() {
    const target = verifyEmail;
    if (!target || cooldown > 0 || submitting) return;
    setError(null);
    setNote(null);
    setSubmitting(true);
    const { error: resendError } = await resendConfirmation(target);
    if (resendError) setError(resendError);
    else {
      setNote(t("auth.verify.resent"));
      setCooldown(RESEND_WAIT);
    }
    setSubmitting(false);
  }

  const backButton = (
    <button
      type="button"
      onClick={stepBack}
      aria-label={t("common.back")}
      className="absolute start-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/5 text-white transition active:scale-95"
    >
      <BackIcon className="h-5 w-5 rtl:rotate-180" />
    </button>
  );

  const column =
    "flex w-full max-w-sm flex-1 flex-col items-center px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]";

  if (view === "verify" || view === "magic") {
    return (
      <AuthShell>
        {backButton}
        <div className={column}>
          <div className="auth-rise mt-14">
            <OpeningEnvelope />
          </div>
          <div className="auth-rise mt-5 flex flex-col items-center gap-1.5 text-center" style={{ animationDelay: "0.15s" }}>
            <h1 className="text-[1.6rem] font-extrabold leading-tight tracking-tight">{t("auth.verify.title")}</h1>
            {view === "verify" ? (
              <>
                <p className="text-[0.95rem] text-[#c3c0ef]">{t("auth.verify.sentTo")}</p>
                <p dir="ltr" className="max-w-full break-all text-[1rem] font-semibold">
                  {verifyEmail}
                </p>
              </>
            ) : (
              <p className="text-[0.95rem] text-[#c3c0ef]">{withEmail(t("auth.checkLink", { email: EMAIL_MARK }), verifyEmail)}</p>
            )}
          </div>

          <div className="auth-rise mt-7 flex w-full max-w-[20rem] flex-col items-center gap-3" style={{ animationDelay: "0.3s" }}>
            {view === "verify" && (
              <button type="button" onClick={() => void runCheck(false)} disabled={submitting} className={primaryButton}>
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#5a2ee0]">
                  <CheckIcon className="h-3 w-3" />
                </span>
                {submitting ? t("auth.checking") : t("auth.verifiedCta")}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={submitting || cooldown > 0}
              className="px-3 py-2 text-[0.9rem] font-medium text-[#b79cff] underline underline-offset-4 disabled:no-underline disabled:opacity-60"
            >
              {t("auth.resendEmail")}
              {cooldown > 0 ? ` (${cooldown})` : ""}
            </button>
            <div aria-live="polite" className="min-h-5">
              {note && <p className="text-center text-[0.85rem] text-[#c3c0ef]">{note}</p>}
              {error && (
                <p role="alert" className={errorClass}>
                  {error}
                </p>
              )}
            </div>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (view === "expired") {
    return (
      <AuthShell>
        {backButton}
        <div className={`${column} justify-center gap-5`}>
          <div className="auth-rise flex flex-col items-center gap-3 text-center">
            <LogoTile />
            <p role="alert" className="max-w-[18rem] text-[1rem] font-semibold leading-snug">
              {linkError}
            </p>
          </div>
          <form
            className="auth-rise flex w-full max-w-[20rem] flex-col gap-2.5"
            style={{ animationDelay: "0.1s" }}
            onSubmit={(event) => {
              event.preventDefault();
              void handleResend();
            }}
          >
            <Field icon={<MailOutlineIcon className="h-5 w-5" />}>
              <input
                type="email"
                required
                autoComplete="email"
                aria-label={t("auth.email")}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={t("auth.email")}
                className={fieldClass}
              />
            </Field>
            <button type="submit" disabled={submitting || cooldown > 0 || !email.trim()} className={primaryButton}>
              {t("auth.resendEmail")}
              {cooldown > 0 ? ` (${cooldown})` : ""}
            </button>
            <div aria-live="polite" className="min-h-5">
              {note && <p className="text-center text-[0.85rem] text-[#c3c0ef]">{note}</p>}
              {error && (
                <p role="alert" className={errorClass}>
                  {error}
                </p>
              )}
            </div>
          </form>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      {backButton}
      <div className={column}>
        <div className="auth-rise flex flex-col items-center gap-1 pt-9 text-center">
          <LogoTile />
          <h1 className="pt-1.5 text-[1.6rem] font-extrabold leading-none tracking-tight">Synthia</h1>
          <p className="text-[0.85rem] text-[#c3c0ef]">{t("auth.tagline")}</p>
        </div>

        <div className="auth-settle -mb-3 mt-1 h-[clamp(8.5rem,23dvh,13.5rem)] w-[min(17rem,78vw)] shrink-0" style={{ animationDelay: "0.1s" }}>
          <img
            src="/auth/character.webp"
            alt=""
            draggable={false}
            className="h-full w-full select-none object-cover object-top"
            style={softEdges("68%")}
          />
        </div>

        <div className="auth-rise relative flex w-full max-w-[20rem] flex-col gap-2.5" style={{ animationDelay: "0.2s" }}>
          <button type="button" onClick={() => void handleProvider("apple")} disabled={provider !== null || submitting} className={socialButton}>
            <AppleIcon className="h-5 w-5" />
            {t("auth.continueApple")}
          </button>
          <button type="button" onClick={() => void handleProvider("google")} disabled={provider !== null || submitting} className={socialButton}>
            <GoogleIcon className="h-5 w-5" />
            {t("auth.continueGoogle")}
          </button>

          <div className="flex items-center gap-3 py-0.5 text-[0.85rem] text-[#9d9ad0]">
            <span className="h-px flex-1 bg-white/15" />
            {t("auth.or")}
            <span className="h-px flex-1 bg-white/15" />
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
            <Field icon={<MailOutlineIcon className="h-5 w-5" />}>
              <input
                type="email"
                required
                autoComplete="email"
                aria-label={t("auth.email")}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={t("auth.email")}
                className={fieldClass}
              />
            </Field>
            <Field icon={<LockOutlineIcon className="h-5 w-5" />}>
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                aria-label={t("auth.password")}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t("auth.password")}
                className={`${fieldClass} pe-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                aria-pressed={showPassword}
                className="absolute end-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[#a9a5e6] active:scale-95"
              >
                <EyeIcon off={!showPassword} className="h-5 w-5" />
              </button>
            </Field>
            <button type="submit" disabled={submitting || provider !== null} className={primaryButton}>
              {submitting
                ? mode === "signin"
                  ? t("auth.signingIn")
                  : t("auth.creatingAccount")
                : mode === "signin"
                ? t("auth.signIn")
                : t("auth.signUp")}
            </button>
          </form>

          <div aria-live="polite">
            {error && (
              <p role="alert" className={errorClass}>
                {error}
              </p>
            )}
          </div>

          <p className="text-center text-[0.88rem] text-[#c3c0ef]">
            {mode === "signin" ? t("auth.noAccountQ") : t("auth.haveAccountQ")}{" "}
            <button
              type="button"
              onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
              className="-my-2 px-1 py-2 font-semibold text-[#b79cff] underline underline-offset-4"
            >
              {mode === "signin" ? t("auth.signUp") : t("auth.signIn")}
            </button>
          </p>
          {mode === "signin" && (
            <button
              type="button"
              onClick={() => void handleMagicLink()}
              disabled={submitting}
              className="-my-1 self-center px-2 py-2 text-[0.85rem] text-[#a9a5e6] underline underline-offset-4"
            >
              {t("auth.emailMeLink")}
            </button>
          )}
        </div>
      </div>
    </AuthShell>
  );
}
