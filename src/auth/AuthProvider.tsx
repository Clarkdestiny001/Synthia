import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "../lib/supabase";
import type { Gender } from "../lib/userProfile";

/** The details asked for on the page after the email is verified. */
export interface ProfileDetails {
  name: string;
  dateOfBirth: string;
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
  signUpWithPassword: (email: string, password: string) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  /** Saves name, date of birth and gender on the account. */
  saveProfile: (details: ProfileDetails) => Promise<{ error: string | null }>;
  /** Saves the address of the profile picture on the account, or removes it with null. */
  savePicture: (url: string | null) => Promise<{ error: string | null }>;
  /** Sends the confirmation email again. */
  resendConfirmation: (email: string) => Promise<{ error: string | null }>;
  /** Set when the person opened an email link that was expired or already used. */
  linkError: string | null;
  clearLinkError: () => void;
  signOut: () => Promise<void>;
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
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const code = params.get("error_code");
  if (!code && !params.get("error")) return null;
  if (code === "otp_expired") return "That email link has expired or was already used. Sign in with your email and password, or ask for a new link.";
  return "That email link didn't work. Try signing in with your email and password.";
}

const NOT_CONFIGURED_ERROR = "Sign-in isn't available yet. Supabase hasn't been configured.";

/** Turns a raw Supabase Auth error message into something safe and
 *  friendly to show a user, never surface Supabase's own wording. */
function mapAuthError(message: string): string {
  const lower = message.toLowerCase();

  if (lower.includes("invalid login credentials")) {
    return "That email or password isn't right.";
  }
  if (lower.includes("already registered") || lower.includes("already exists")) {
    return "That email is already registered. Try signing in instead.";
  }
  if (lower.includes("password") && (lower.includes("at least") || lower.includes("weak") || lower.includes("short"))) {
    return "Choose a password with at least 6 characters.";
  }
  if (lower.includes("confirm")) {
    return "Please confirm your email first. Check your inbox for a link.";
  }
  if (lower.includes("invalid") && lower.includes("email")) {
    return "That doesn't look like a valid email address.";
  }
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  if (lower.includes("network") || lower.includes("fetch")) {
    return "Couldn't reach the server. Check your connection and try again.";
  }
  return "Something went wrong. Please try again.";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [linkError, setLinkError] = useState<string | null>(null);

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

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  async function signInWithEmail(email: string): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: NOT_CONFIGURED_ERROR };
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: siteUrl() },
    });
    return { error: error ? mapAuthError(error.message) : null };
  }

  async function signInWithPassword(email: string, password: string): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: NOT_CONFIGURED_ERROR };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? mapAuthError(error.message) : null };
  }

  async function signUpWithPassword(
    email: string,
    password: string
  ): Promise<{ error: string | null; needsConfirmation: boolean }> {
    if (!isSupabaseConfigured) return { error: NOT_CONFIGURED_ERROR, needsConfirmation: false };

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: siteUrl(),
      },
    });
    if (error) return { error: mapAuthError(error.message), needsConfirmation: false };

    // Supabase returns a user but no session when email confirmation is required.
    return { error: null, needsConfirmation: !data.session };
  }

  async function resendConfirmation(email: string): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: NOT_CONFIGURED_ERROR };
    const { error } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: siteUrl() },
    });
    return { error: error ? mapAuthError(error.message) : null };
  }

  async function saveProfile(details: ProfileDetails): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: NOT_CONFIGURED_ERROR };
    // Saved on the account so every device and every character sees it.
    const payload = { data: { full_name: details.name, date_of_birth: details.dateOfBirth, gender: details.gender } };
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
          error: 'Your sign-in expired. Tap "Use a different account" below, then sign in again with your email and password.',
        };
      }
      return { error: "Couldn't save that. Please try again." };
    }
    const updated = result.data.user;
    if (updated) setSession((current) => (current ? { ...current, user: updated } : current));
    return { error: null };
  }

  async function savePicture(url: string | null): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: NOT_CONFIGURED_ERROR };
    // Only the picture's address goes on the account. Other details are left as they are.
    const payload = { data: { avatar_url: url } };
    let result = await supabase.auth.updateUser(payload);
    if (result.error) {
      const refreshed = await supabase.auth.refreshSession();
      if (refreshed.data.session) result = await supabase.auth.updateUser(payload);
    }
    if (result.error) return { error: "Couldn't save your picture. Please try again." };
    const updated = result.data.user;
    if (updated) setSession((current) => (current ? { ...current, user: updated } : current));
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
    resendConfirmation,
    linkError,
    clearLinkError: () => setLinkError(null),
    signOut,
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
