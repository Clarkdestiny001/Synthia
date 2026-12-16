import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/**
 * True once both env vars are actually set. Every consumer (auth, the
 * character repository/service) checks this before assuming Supabase will
 * respond, so the app degrades to the local fallback data and a disabled
 * auth flow instead of crashing when `.env.local` hasn't been created yet.
 * See .env.example for the variables to set.
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseConfigured) {
  // eslint-disable-next-line no-console
  console.warn(
    "[supabase] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set, see .env.example. " +
      "Running with the local demo character set and sign-in disabled."
  );
}

/**
 * The address as it was when the page opened. Supabase removes the sign-in details from the address bar as soon as it
 * has read them, so anything that needs to know how the person arrived (an email link, a failed link) reads this copy.
 */
export const INITIAL_URL = typeof window === "undefined" ? { hash: "", search: "" } : { hash: window.location.hash, search: window.location.search };

export const supabase = createClient(supabaseUrl ?? "https://placeholder.supabase.co", supabaseAnonKey ?? "placeholder-anon-key");
