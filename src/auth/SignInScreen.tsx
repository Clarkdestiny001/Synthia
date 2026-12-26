import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { authStepOf, goBack, pushAuthEntry, replaceAuthStep } from "../navigation/appHistory";
import { BackIcon, CheckIcon, ChevronRightIcon } from "../components/icons";
import { useT } from "../i18n";
import { useAuth } from "./AuthProvider";
import { AuthShell, LogoTile, OpeningEnvelope } from "./AuthParts";
import { AppleIcon, EyeIcon, GoogleIcon, LockOutlineIcon, MailOutlineIcon } from "./authIcons";
import { ConsentChecks, CountryField, DobFields, useDobFields } from "./AgeFields";
import { PRIVACY_VERSION, TERMS_VERSION, isPlausibleDob, precheckRegistration } from "../lib/agePolicy";

interface SignInScreenProps {
  onBack: () => void;
}

type Mode = "signin" | "signup";
type View = "form" | "verify" | "magic" | "expired";
/** Sign up is three screens: date of birth, country or region, then email, password and the agreements. */
type SignupStep = "dob" | "country" | "account";
const SIGNUP_STEPS: SignupStep[] = ["dob", "country", "account"];

const RESEND_WAIT = 30;

const fieldClass =
  "h-11 w-full rounded-full border border-[color:var(--a-field-border)] bg-[color:var(--a-field-bg)] ps-11 pe-4 text-[0.95rem] text-[color:var(--a-text)] placeholder:text-[color:var(--a-field-hint)] transition focus:border-[#7b4dff] focus:outline-none focus:ring-2 focus:ring-[#8b6cff]/40";

const fieldLight =
  "h-11 w-full rounded-[0.9rem] border border-[#ddd6f7] bg-white ps-11 pe-4 text-[0.95rem] text-[#15153f] placeholder:text-[#9a97c0] transition focus:border-[#7b4dff] focus:outline-none focus:ring-2 focus:ring-[#7b4dff]/25";

const cardButton =
  "relative flex h-11 w-full items-center justify-center rounded-[0.9rem] bg-gradient-to-r from-[#7b4dff] to-[#4f27d6] px-6 text-[0.95rem] font-semibold text-white shadow-[0_6px_16px_rgba(90,46,224,0.4)] transition active:scale-[0.98] disabled:opacity-60";

const cardSocial =
  "flex h-11 items-center justify-center gap-2 rounded-[0.9rem] border border-[#ddd6f7] bg-white px-3 text-[0.95rem] font-semibold text-[#15153f] transition active:scale-[0.98] disabled:opacity-60";

const primaryButton =
  "flex h-11 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-b from-[#7b4dff] to-[#5a2ee0] px-6 text-[0.95rem] font-semibold text-white shadow-[0_8px_22px_rgba(106,64,240,0.5)] ring-1 ring-white/15 transition active:scale-[0.98] disabled:opacity-60";

const errorClass = "px-1 text-center text-[0.85rem] leading-snug text-[color:var(--a-error)]";

const EMAIL_MARK = "\u0001";

/** Puts the email (bold, always left to right) where the translated sentence has {email}. */
function withEmail(text: string, email: string): ReactNode {
  const [before, after = ""] = text.split(EMAIL_MARK);
  return (
    <>
      {before}
      <span dir="ltr" className="font-semibold text-[color:var(--a-text)]">
        {email}
      </span>
      {after}
    </>
  );
}

function Field({ icon, children, light = false }: { icon: ReactNode; children: ReactNode; light?: boolean }) {
  return (
    <div className="relative">
      <span className={`pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 ${light ? "text-[#6a3df0]" : "text-[color:var(--a-field-icon)]"}`}>{icon}</span>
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
  const dobFields = useDobFields();
  const [country, setCountry] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  // What was typed lives in this component, so going back a step (or reading the Terms) never loses it. A page that
  // is reloaded on a later step has nothing typed, so it always starts at the first step again.
  const [signupStep, setSignupStep] = useState<SignupStep>("dob");

  const viewRef = useRef(view);
  viewRef.current = view;
  const pendingRef = useRef(pendingEmail);
  pendingRef.current = pendingEmail;
  const magicRef = useRef(false);
  const checking = useRef(false);
  const dobRef = useRef("");
  dobRef.current = dobFields.dob;
  const countryRef = useRef("");
  countryRef.current = country;

  useEffect(() => {
    const step = authStepOf();
    if (step === "signup-country" || step === "signup-account") replaceAuthStep("signup");
  }, []);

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
      // Never show a later sign-up step whose earlier answers are missing.
      if (step === "signup-account" && dobRef.current && countryRef.current) setSignupStep("account");
      else if (step === "signup-country" && dobRef.current) setSignupStep("country");
      else setSignupStep("dob");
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

  // When the person comes back to this tab (from their mail app, say), look once whether the account is verified.
  useEffect(() => {
    if (view !== "verify") return;
    function onVisible() {
      if (!document.hidden) void runCheck(true);
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [view, runCheck]);

  function switchMode(next: Mode) {
    setMode(next);
    setSignupStep("dob");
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
    if (view === "form" && mode === "signup" && signupStep !== "dob") {
      setError(null);
      const step = authStepOf();
      if (step === "signup-country" || step === "signup-account") goBack(window.location.pathname);
      else setSignupStep(signupStep === "account" ? "country" : "dob");
      return;
    }
    onBack();
  }

  /** Date of birth, then country: each is checked before the next screen opens. Nothing is stored or sent as an account yet. */
  async function handleSignupContinue() {
    if (submitting) return;
    setError(null);
    if (signupStep === "dob") {
      if (!dobFields.dob || !isPlausibleDob(dobFields.dob)) return setError(t("age.val.dob"));
      pushAuthEntry("signup-country");
      setSignupStep("country");
      return;
    }
    if (!country) return setError(t("age.val.country"));
    setSubmitting(true);
    // Ask now, so someone who cannot register is told before they type an email address. The server asks again at the end.
    const verdict = await precheckRegistration(dobFields.dob, country);
    setSubmitting(false);
    if (verdict === "age" || verdict === "region" || verdict === "review") {
      setError(t(verdict === "age" ? "age.inline.age" : verdict === "region" ? "age.inline.region" : "age.inline.review"));
      return;
    }
    pushAuthEntry("signup-account");
    setSignupStep("account");
  }

  function handleFormSubmit(event: FormEvent) {
    if (mode === "signup" && signupStep !== "account") {
      event.preventDefault();
      void handleSignupContinue();
      return;
    }
    void handleSubmit(event);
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
      const dob = dobFields.dob;
      if (!dob || !isPlausibleDob(dob)) {
        setError(t("age.val.dob"));
        setSignupStep("dob");
        setSubmitting(false);
        return;
      }
      if (!country) {
        setError(t("age.val.country"));
        setSignupStep("country");
        setSubmitting(false);
        return;
      }
      if (!acceptTerms || !acceptPrivacy) {
        setError(t("age.val.terms"));
        setSubmitting(false);
        return;
      }
      // Ask first, so someone who cannot register is told clearly before an account is even attempted.
      // If this check cannot be reached, the database still refuses an ineligible sign up.
      const verdict = await precheckRegistration(dob, country);
      if (verdict === "age" || verdict === "region" || verdict === "review") {
        setError(t(verdict === "age" ? "age.inline.age" : verdict === "region" ? "age.inline.region" : "age.inline.review"));
        setSubmitting(false);
        return;
      }
      const { error: signUpError, needsConfirmation } = await signUpWithPassword(trimmedEmail, password, {
        dateOfBirth: dob,
        country,
        termsVersion: TERMS_VERSION,
        privacyVersion: PRIVACY_VERSION,
      });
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
      className="absolute start-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--a-edge)] bg-[color:var(--a-edge-bg)] text-[color:var(--a-text)] transition active:scale-95"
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
        <div className={`${column} justify-center`}>
          <div className="auth-rise">
            <OpeningEnvelope large />
          </div>
          <div className="auth-rise mt-5 flex flex-col items-center gap-1.5 text-center" style={{ animationDelay: "0.15s" }}>
            <h1 className="text-[1.9rem] font-extrabold leading-tight tracking-tight">{t("auth.verify.title")}</h1>
            {view === "verify" ? (
              <>
                <p className="text-[1.05rem] text-[color:var(--a-muted)]">{t("auth.verify.sentTo")}</p>
                <p dir="ltr" className="max-w-full break-all text-[1.1rem] font-semibold">
                  {verifyEmail}
                </p>
              </>
            ) : (
              <p className="text-[0.95rem] text-[color:var(--a-muted)]">{withEmail(t("auth.checkLink", { email: EMAIL_MARK }), verifyEmail)}</p>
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
              className="px-3 py-2 text-[0.9rem] font-medium text-[color:var(--a-accent)] underline underline-offset-4 disabled:no-underline disabled:opacity-60"
            >
              {t("auth.resendEmail")}
              {cooldown > 0 ? ` (${cooldown})` : ""}
            </button>
            <div aria-live="polite" className="min-h-5">
              {note && <p className="text-center text-[0.85rem] text-[color:var(--a-muted)]">{note}</p>}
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
              {note && <p className="text-center text-[0.85rem] text-[color:var(--a-muted)]">{note}</p>}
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

  const isSignup = mode === "signup";
  const [titleBefore, titleAccent = "", titleAfter = ""] = (isSignup ? t(`auth.step.${signupStep}.title`) : t("auth.signinTitle")).split("*");
  const stepNumber = SIGNUP_STEPS.indexOf(signupStep) + 1;
  const onFirstScreen = !isSignup || signupStep === "dob";
  const busy = submitting || provider !== null;

  return (
    <AuthShell>
      {backButton}
      <div className="flex min-h-dvh w-full max-w-md flex-col justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]">
        <header className="auth-rise flex items-center justify-center gap-2.5 pt-1">
          <LogoTile />
          <h1 className="text-[1.75rem] font-extrabold leading-none tracking-tight">Synthia</h1>
        </header>

        {/* The character takes whatever height is left, so the page never has dead space. The card covers her hips. */}
        <div className="auth-settle relative -mb-8 min-h-[9rem] max-h-[27rem] flex-1" style={{ animationDelay: "0.1s" }}>
          <span
            aria-hidden="true"
            className="absolute inset-x-[10%] bottom-[8%] top-[8%] rounded-full bg-[radial-gradient(closest-side,rgba(124,77,255,0.5),rgba(124,77,255,0))] blur-xl"
          />
          <img src="/auth/presenter.webp" alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-contain object-bottom" />
        </div>

        <section className="auth-rise relative z-10 flex flex-col gap-2.5 rounded-[1.6rem] bg-white p-4 text-[#15153f] shadow-[0_18px_50px_rgba(40,25,130,0.3)]" style={{ animationDelay: "0.2s" }}>
          <div className="flex flex-col gap-0.5 text-center">
            <h2 className="text-[1.4rem] font-extrabold leading-tight tracking-tight">
              {titleBefore}
              <span className="text-[#6a3df0]">{titleAccent}</span>
              {titleAfter}
            </h2>
            <p className="text-[0.82rem] text-[#5c5a85]">{isSignup ? t(`auth.step.${signupStep}.sub`) : t("auth.signinSub")}</p>
          </div>

          {isSignup && (
            <div className="flex flex-col gap-1.5" role="group" aria-label={t("auth.step.progress", { n: stepNumber, total: SIGNUP_STEPS.length })}>
              <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
                {SIGNUP_STEPS.map((item, index) => (
                  <span key={item} className={`h-1.5 rounded-full transition-colors ${index < stepNumber ? "bg-[#6a3df0]" : "bg-[#e6e1fa]"}`} />
                ))}
              </div>
              <p className="text-center text-[0.75rem] font-semibold text-[#6b6990]">{t("auth.step.progress", { n: stepNumber, total: SIGNUP_STEPS.length })}</p>
            </div>
          )}

          {onFirstScreen && (
          <div role="tablist" className="grid grid-cols-2 gap-1 rounded-[0.9rem] bg-[#efebfd] p-1">
            {(["signup", "signin"] as const).map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={mode === item}
                onClick={() => mode !== item && switchMode(item)}
                className={`h-9 rounded-[0.7rem] text-[0.9rem] font-semibold transition ${
                  mode === item ? "bg-gradient-to-b from-[#7b4dff] to-[#5a2ee0] text-white shadow-[0_3px_8px_rgba(90,46,224,0.35)]" : "text-[#1b1b4a]"
                }`}
              >
                {item === "signup" ? t("auth.signUp") : t("auth.signIn")}
              </button>
            ))}
          </div>
          )}

          <form onSubmit={handleFormSubmit} className="flex flex-col gap-2.5">
            {isSignup && signupStep === "dob" && <DobFields fields={dobFields} />}
            {isSignup && signupStep === "country" && <CountryField value={country} onChange={setCountry} />}
            {(!isSignup || signupStep === "account") && (
              <>
            <Field light icon={<MailOutlineIcon className="h-5 w-5" />}>
              <input
                type="email"
                required
                autoComplete="email"
                aria-label={t("auth.email")}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={t("auth.email")}
                className={fieldLight}
              />
            </Field>
            <Field light icon={<LockOutlineIcon className="h-5 w-5" />}>
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete={isSignup ? "new-password" : "current-password"}
                aria-label={t("auth.password")}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t("auth.password")}
                className={`${fieldLight} pe-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                aria-pressed={showPassword}
                className="absolute end-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[#6a3df0] active:scale-95"
              >
                <EyeIcon off={!showPassword} className="h-5 w-5" />
              </button>
            </Field>
              </>
            )}
            {isSignup && signupStep === "account" && (
              <ConsentChecks terms={acceptTerms} privacy={acceptPrivacy} onTerms={setAcceptTerms} onPrivacy={setAcceptPrivacy} />
            )}
            {!isSignup && (
              <button
                type="button"
                onClick={() => void handleMagicLink()}
                disabled={busy}
                className="-my-1 self-end px-1 py-1.5 text-[0.85rem] font-semibold text-[#6a3df0]"
              >
                {t("auth.emailMeLink")}
              </button>
            )}
            <button type="submit" disabled={busy} className={cardButton}>
              {isSignup && signupStep !== "account"
                ? t("common.continue")
                : submitting
                  ? isSignup
                    ? t("auth.creatingAccount")
                    : t("auth.signingIn")
                  : isSignup
                    ? t("auth.signUp")
                    : t("auth.signIn")}
              <ChevronRightIcon className="absolute end-4 h-4 w-4 rtl:rotate-180" />
            </button>
          </form>

          <div aria-live="polite">
            {error && (
              <p role="alert" className="px-1 text-center text-[0.85rem] leading-snug text-[#c92f1c]">
                {error}
              </p>
            )}
          </div>

          {onFirstScreen && (
          <>
          <div className="flex items-center gap-3 text-[0.8rem] text-[#6b6990]">
            <span className="h-px flex-1 bg-[#e6e1fa]" />
            {t("auth.orContinueWith")}
            <span className="h-px flex-1 bg-[#e6e1fa]" />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => void handleProvider("google")} disabled={busy} className={cardSocial}>
              <GoogleIcon className="h-5 w-5" />
              Google
            </button>
            <button type="button" onClick={() => void handleProvider("apple")} disabled={busy} className={cardSocial}>
              <AppleIcon className="h-5 w-5" />
              Apple
            </button>
          </div>
          </>
          )}
        </section>

        <p className="auth-rise pt-3 text-center text-[0.88rem] text-[color:var(--a-muted)]" style={{ animationDelay: "0.3s" }}>
          {isSignup ? t("auth.haveAccountQ") : t("auth.noAccountQ")}{" "}
          <button type="button" onClick={() => switchMode(isSignup ? "signin" : "signup")} className="-my-2 px-1 py-2 font-semibold text-[color:var(--a-accent)]">
            {isSignup ? t("auth.signIn") : t("auth.signUp")}
          </button>
        </p>
      </div>
    </AuthShell>
  );
}
