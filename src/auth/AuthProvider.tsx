import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured, INITIAL_URL } from "../lib/supabase";
import type { Gender } from "../lib/userProfile";
import { tr } from "../i18n/store";
import { callPolicyApi, type PolicyState } from "../lib/agePolicy";
import { refreshPolicyOnce } from "../lib/policyRefresh";

export interface SignUpAge {
  dateOfBirth: string;
  country: string;
  termsVersion: string;
  privacyVersion: string;
}

/** What the age gate answered after a submission. `ended` means the account was removed because of age. */
export interface GateOutcome {
  error: string | null;
  ended: boolean;
}

/** The details asked for on the page after the email is verified. */
export interface ProfileDetails {
  name: string;
  gender: Gender;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  /** True only while the initial session check is in flight. */
  loading: boolean;
  /** Sends a magic sign-in link, kept as the secondary option. */
  signInWithEmail: (email: string) => Promise<{ error: string | null }>;
  signInWithPassword: (email: string, password: string) => Promise<{ error: string | null }>;
  /** `needsConfirmation` is true when Supabase requires email confirmation before a session exists. */
  signUpWithPassword: (email: string, password: string, age: SignUpAge) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  /** Saves name, date of birth and gender on the account. */
  saveProfile: (details: ProfileDetails) => Promise<{ error: string | null }>;
  /** Saves the address of the profile picture on the account, or removes it with null. */
  savePicture: (url: string | null) => Promise<{ error: string | null }>;
  /** Saves the interface language on the account, so it follows the person across devices. */
  saveLanguage: (code: string) => Promise<{ error: string | null }>;
  /** Starts Apple or Google sign-in. On success the page leaves for the provider, so a result only comes back on a problem. */
  signInWithProvider: (provider: "apple" | "google") => Promise<{ error: string | null }>;
  /** Checks right now whether the account has been verified (here or in another tab). */
  checkVerified: (email: string, password: string) => Promise<{ verified: boolean; error: string | null }>;
  /** The email the person is waiting to verify, kept for this tab only. */
  pendingEmail: string;
  /** True once, right after an account is verified, until the welcome page is dismissed. */
  welcomePending: boolean;
  dismissWelcome: () => void;
  /** Sends the confirmation email again. */
  resendConfirmation: (email: string) => Promise<{ error: string | null }>;
  /** Set when the person opened an email link that was expired or already used. */
  linkError: string | null;
  clearLinkError: () => void;
  signOut: () => Promise<void>;
  /** The server's current age and country decision for the signed-in person. Null until it has answered. */
  policy: PolicyState | null;
  /** "loading" while asking, "error" when the policy service did not answer. Never treated as permission. */
  policyStatus: "idle" | "loading" | "ready" | "error";
  refreshPolicy: () => Promise<void>;
  /** Sends date of birth, country and the accepted document versions for the signed-in account. */
  submitAgeGate: (details: { dateOfBirth: string | null; country: string | null; termsVersion: string; privacyVersion: string }) => Promise<GateOutcome>;
  /** Asks for a human review (country or age). Goes to the Service Center queue. */
  requestReview: (reason: string) => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/**
 * Where email links should send the person back to. Set VITE_SITE_URL to your
 * live address so links never point at localhost. Falls back to the page the
 * person is on. The address must also be allowed in Supabase (Authentication,
 * URL Configuration).
 */
function siteUrl(): string {
  const configured = (import.meta.env as unknown as Record<string, unknown>).VITE_SITE_URL;
  if (typeof configured === "string" && configured.startsWith("http")) return configured.replace(/\/+$/, "");
  return window.location.origin;
}

/** Reads a problem Supabase puts in the address when an email link fails. */
function readLinkError(): string | null {
  const params = new URLSearchParams(INITIAL_URL.hash.replace(/^#/, ""));
  const code = params.get("error_code");
  if (!code && !params.get("error")) return null;
  if (code === "otp_expired") return tr("auth.err.linkExpired");
  return tr("auth.err.linkFailed");
}

/** True when the address the page opened with is the end of a sign-up confirmation link. */
function openedFromSignupLink(): boolean {
  const params = new URLSearchParams(INITIAL_URL.hash.replace(/^#/, ""));
  return params.get("type") === "signup" && Boolean(params.get("access_token"));
}

const PENDING_KEY = "synthia.pendingEmail";

function readPending(): string {
  try {
    return window.sessionStorage.getItem(PENDING_KEY) ?? "";
  } catch {
    return "";
  }
}

function writePending(email: string) {
  try {
    if (email) window.sessionStorage.setItem(PENDING_KEY, email);
    else window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* private mode: the email just isn't remembered */
  }
}

function notConfiguredError(): string {
  return tr("auth.err.notConfigured");
}

/** Turns a raw Supabase Auth error message into something safe and
 *  friendly to show a user, never surface Supabase's own wording. */
function mapAuthError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes("database error saving new user") || lower.includes("age_policy")) {
    return tr("age.err.signupRefused");
  }
  if (lower.includes("signups not allowed") || lower.includes("not allowed for otp")) {
    return tr("age.err.noAccount");
  }
  if (lower.includes("invalid login credentials")) {
    return tr("auth.err.badCredentials");
  }
  if (lower.includes("already registered") || lower.includes("already exists")) {
    return tr("auth.err.alreadyRegistered");
  }
  if (lower.includes("password") && (lower.includes("at least") || lower.includes("weak") || lower.includes("short"))) {
    return tr("auth.err.weakPassword");
  }
  if (lower.includes("confirm")) {
    return tr("auth.err.confirmFirst");
  }
  if (lower.includes("invalid") && lower.includes("email")) {
    return tr("auth.err.invalidEmail");
  }
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return tr("auth.err.tooMany");
  }
  if (lower.includes("network") || lower.includes("fetch")) {
    return tr("auth.err.network");
  }
  return tr("common.somethingWrong");
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState(readPending);
  // Arriving from the sign-up link shows the welcome page. So does the page that was waiting for that link.
  const [welcomePending, setWelcomePending] = useState(openedFromSignupLink);
  const [policy, setPolicy] = useState<PolicyState | null>(null);
  const [policyStatus, setPolicyStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const awaiting = useRef(Boolean(readPending()));
  const welcomeHandled = useRef(false);

  useEffect(() => {
    const problem = readLinkError();
    if (problem) {
      setLinkError(problem);
      // Tidy the address bar so the error isn't shown again on refresh.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    // Whatever happens while the saved sign-in is read (even an error), "loading" always ends, so no screen waits forever.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session);
        if (!data.session) setWelcomePending(false);
        else if (openedFromSignupLink()) welcomeHandled.current = true;
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
      if (nextSession && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) finishVerification();
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function signInWithEmail(email: string): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError() };
    const { error } = await supabase.auth.signInWithOtp({
      email,
      // A sign in link must never create an account: new accounts go through the form that asks for age and country.
      options: { emailRedirectTo: siteUrl(), shouldCreateUser: false },
    });
    return { error: error ? mapAuthError(error.message) : null };
  }

  async function signInWithPassword(email: string, password: string): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError() };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? mapAuthError(error.message) : null };
  }

  async function signUpWithPassword(
    email: string,
    password: string,
    age: SignUpAge
  ): Promise<{ error: string | null; needsConfirmation: boolean }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError(), needsConfirmation: false };

    awaiting.current = true;
    welcomeHandled.current = false;
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: siteUrl(),
        // The database checks these before the account exists. They are not used for anything after that.
        data: { date_of_birth: age.dateOfBirth, country: age.country, terms_version: age.termsVersion, privacy_version: age.privacyVersion },
      },
    });
    if (error) {
      awaiting.current = false;
      return { error: mapAuthError(error.message), needsConfirmation: false };
    }

    // For an email that already has an account Supabase pretends it worked (to avoid revealing who is registered), sends
    // no email, and returns a user with no identities. Say so plainly instead of showing a verify page nobody can finish.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      awaiting.current = false;
      return { error: tr("auth.err.alreadyRegistered"), needsConfirmation: false };
    }

    // Supabase returns a user but no session when email confirmation is required.
    if (!data.session) {
      writePending(email);
      setPendingEmail(email);
    }
    return { error: null, needsConfirmation: !data.session };
  }

  async function signInWithProvider(provider: "apple" | "google"): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError() };
    // Ask Supabase which sign-in providers are switched on, so a provider that is off never sends the person to an error page.
    try {
      const env = import.meta.env as unknown as Record<string, string | undefined>;
      const response = await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: env.VITE_SUPABASE_ANON_KEY ?? "" } });
      if (response.ok) {
        const settings = (await response.json()) as { external?: Record<string, boolean> };
        if (settings.external && settings.external[provider] === false) return { error: tr("auth.err.providerOff") };
      }
    } catch {
      // The check itself failed (offline, blocked). Let the provider answer for itself.
    }
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: siteUrl() } });
    return { error: error ? tr("auth.err.providerOff") : null };
  }

  /** Verified while this page was waiting (link opened in another tab, or the button pressed). Runs once. */
  function finishVerification() {
    if (!awaiting.current || welcomeHandled.current) return;
    welcomeHandled.current = true;
    awaiting.current = false;
    writePending("");
    setPendingEmail("");
    setWelcomePending(true);
  }

  async function checkVerified(email: string, password: string): Promise<{ verified: boolean; error: string | null }> {
    if (!isSupabaseConfigured) return { verified: false, error: notConfiguredError() };
    // Verified in another tab of this browser: the session is already saved here.
    const existing = await supabase.auth.getSession();
    if (existing.data.session) {
      finishVerification();
      return { verified: true, error: null };
    }
    if (!password) return { verified: false, error: tr("auth.err.confirmFirst") };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { verified: false, error: mapAuthError(error.message) };
    finishVerification();
    return { verified: true, error: null };
  }

  async function resendConfirmation(email: string): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError() };
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: siteUrl() },
    });
    return { error: error ? mapAuthError(error.message) : null };
  }

  async function saveProfile(details: ProfileDetails): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError() };
    // Saved on the account so every device and every character sees it.
    // The date of birth is never written here: age is held in the protected age records, not in editable account data.
    const payload = { data: { full_name: details.name, gender: details.gender } };
    let result = await supabase.auth.updateUser(payload);
    if (result.error) {
      // Right after an email link the stored sign-in can be stale. Refresh it once and try again.
      const refreshed = await supabase.auth.refreshSession();
      if (refreshed.data.session) result = await supabase.auth.updateUser(payload);
    }
    if (result.error) {
      const reason = result.error.message.toLowerCase();
      if (reason.includes("session") || reason.includes("jwt") || reason.includes("token")) {
        return {
          error: tr("auth.err.sessionExpired"),
        };
      }
      return { error: tr("auth.err.saveFailed") };
    }
    const updated = result.data.user;
    if (updated) setSession((current) => (current ? { ...current, user: updated } : current));
    return { error: null };
  }

  async function savePicture(url: string | null): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError() };
    // Only the picture's address goes on the account. Other details are left as they are.
    const payload = { data: { avatar_url: url } };
    let result = await supabase.auth.updateUser(payload);
    if (result.error) {
      const refreshed = await supabase.auth.refreshSession();
      if (refreshed.data.session) result = await supabase.auth.updateUser(payload);
    }
    if (result.error) return { error: tr("auth.err.pictureFailed") };
    const updated = result.data.user;
    if (updated) setSession((current) => (current ? { ...current, user: updated } : current));
    return { error: null };
  }

  async function saveLanguage(code: string): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: notConfiguredError() };
    // Only the language goes on the account, so it follows the person to every device. Other details stay as they are.
    const payload = { data: { language: code } };
    let result = await supabase.auth.updateUser(payload);
    if (result.error) {
      const refreshed = await supabase.auth.refreshSession();
      if (refreshed.data.session) result = await supabase.auth.updateUser(payload);
    }
    if (result.error) return { error: tr("auth.languageSaveFailed") };
    const updated = result.data.user;
    if (updated) setSession((current) => (current ? { ...current, user: updated } : current));
    return { error: null };
  }

  const userId = session?.user.id ?? null;
  const accessToken = session?.access_token ?? null;
  // Read by the background re-check, which can run long after the render that created it.
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = accessToken;
  const policyRef = useRef<PolicyState | null>(null);
  policyRef.current = policy;

  async function refreshPolicy(): Promise<void> {
    if (!isSupabaseConfigured || !tokenRef.current) return;
    // Someone who was already cleared stays in the app while this runs and if it fails: the server still refuses every
    // request on its own. Only a first check, with nothing to show yet, waits on a loading screen or a retry screen.
    const background = policyRef.current !== null;
    if (!background) setPolicyStatus("loading");
    const outcome = await refreshPolicyOnce({
      getToken: async () => {
        try {
          const { data } = await supabase.auth.getSession();
          return data.session?.access_token ?? tokenRef.current;
        } catch {
          return tokenRef.current;
        }
      },
      renewSession: async () => {
        try {
          const { data, error } = await supabase.auth.refreshSession();
          if (data.session) return { token: data.session.access_token, gone: false };
          const status = (error as { status?: number } | null)?.status;
          return { token: null, gone: typeof status === "number" && status >= 400 && status < 500 };
        } catch {
          return { token: null, gone: false };
        }
      },
      call: (token) => callPolicyApi("check", token),
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    if (outcome.kind === "ok") {
      setPolicy(outcome.policy);
      setPolicyStatus("ready");
    } else if (outcome.kind === "session_gone") {
      // The saved sign-in belongs to an account that no longer exists. Retrying can never work, so go to sign in.
      await supabase.auth.signOut();
    } else if (!background) {
      setPolicyStatus("error");
    }
  }

  // Asked again whenever a different person signs in, and when the tab is restored from the background.
  useEffect(() => {
    if (!userId) {
      setPolicy(null);
      setPolicyStatus("idle");
      return;
    }
    // A different person: nothing from the last one may stay on screen while this answer is fetched.
    policyRef.current = null;
    setPolicy(null);
    void refreshPolicy();
    function onVisible() {
      if (!document.hidden) void refreshPolicy();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  async function submitAgeGate(details: { dateOfBirth: string | null; country: string | null; termsVersion: string; privacyVersion: string }): Promise<GateOutcome> {
    if (!accessToken) return { error: tr("auth.err.sessionExpired"), ended: false };
    try {
      const { status, data } = await callPolicyApi("submit", accessToken, {
        dob: details.dateOfBirth,
        country: details.country,
        termsVersion: details.termsVersion,
        privacyVersion: details.privacyVersion,
      });
      if (status !== 200) return { error: tr("age.err.unavailable"), ended: false };
      const ended = Boolean(data && typeof data === "object" && (data as { deleted?: unknown }).deleted === true);
      if (ended) {
        await supabase.auth.signOut();
        return { error: null, ended: true };
      }
      await refreshPolicy();
      return { error: null, ended: false };
    } catch {
      return { error: tr("age.err.unavailable"), ended: false };
    }
  }

  async function requestReview(reason: string): Promise<{ error: string | null }> {
    const { error } = await supabase.rpc("submit_eligibility_request", {
      p_kind: "eligibility_review",
      p_requested_dob: null,
      p_requested_country: null,
      p_reason: reason,
    });
    if (error) return { error: tr("age.err.unavailable") };
    await refreshPolicy();
    return { error: null };
  }

  async function signOut() {
    if (!isSupabaseConfigured) return;
    await supabase.auth.signOut();
  }

  const value: AuthContextValue = {
    session,
    user: session?.user ?? null,
    loading,
    signInWithEmail,
    signInWithPassword,
    signUpWithPassword,
    saveProfile,
    savePicture,
    saveLanguage,
    signInWithProvider,
    checkVerified,
    pendingEmail,
    welcomePending,
    dismissWelcome: () => setWelcomePending(false),
    resendConfirmation,
    linkError,
    clearLinkError: () => setLinkError(null),
    signOut,
    policy,
    policyStatus,
    refreshPolicy,
    submitAgeGate,
    requestReview,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
