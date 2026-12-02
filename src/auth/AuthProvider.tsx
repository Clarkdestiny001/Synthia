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
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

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
      options: { emailRedirectTo: window.location.origin },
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
        emailRedirectTo: window.location.origin,
      },
    });
    if (error) return { error: mapAuthError(error.message), needsConfirmation: false };

    // Supabase returns a user but no session when email confirmation is required.
    return { error: null, needsConfirmation: !data.session };
  }

  async function saveProfile(details: ProfileDetails): Promise<{ error: string | null }> {
    if (!isSupabaseConfigured) return { error: NOT_CONFIGURED_ERROR };
    // Saved on the account so every device and every character sees it.
    const { data, error } = await supabase.auth.updateUser({
      data: { full_name: details.name, date_of_birth: details.dateOfBirth, gender: details.gender },
    });
    if (error) return { error: "Couldn't save that. Please try again." };
    const updated = data.user;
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
