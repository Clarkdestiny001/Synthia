import { supabase } from "../lib/supabase";
import type { LLMProvider } from "./llm-provider.interface";

const ENDPOINT = "/api/conversation-reply";

/**
 * Cached for the lifetime of the page load — one cheap capability check
 * instead of one per message. Resolves false on any error, so a network
 * hiccup degrades to the mock layer rather than blocking sending.
 */
let configuredCheck: Promise<boolean> | null = null;

/** Whether the server actually has GEMINI_API_KEY set. Doesn't call Gemini. */
export function isGeminiConfigured(): Promise<boolean> {
  if (!configuredCheck) {
    configuredCheck = fetch(ENDPOINT, { method: "GET" })
      .then((response) => (response.ok ? response.json() : { configured: false }))
      .then((data: { configured?: boolean }) => Boolean(data?.configured))
      .catch(() => false);
  }
  return configuredCheck;
}

/**
 * Implements the provider-neutral LLMProvider interface by calling our own
 * /api/conversation-reply endpoint, which is the only thing that ever talks
 * to Gemini. No SDK, no API key, nothing Gemini-specific on the client at
 * all beyond this one fetch call.
 */
export const geminiProvider: LLMProvider = {
  async generateReply({ systemPrompt, history, userMessage }) {
    // Same session AuthProvider already manages — the server verifies this
    // exact token, so an unauthenticated caller (no session, no token)
    // never gets past the endpoint's auth check.
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;

    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ systemPrompt, history, userMessage }),
      });
    } catch {
      throw new Error("Couldn't reach the character brain right now.");
    }

    if (!response.ok) {
      // Covers 401 (not signed in / expired session) the same as any other
      // failure — this should surface as a real error, never be silently
      // swallowed into a fake reply.
      throw new Error("The character couldn't respond right now.");
    }

    const data = (await response.json().catch(() => null)) as { text?: unknown } | null;
    if (!data || typeof data.text !== "string" || data.text.trim().length === 0) {
      throw new Error("The character didn't say anything back.");
    }

    return { text: data.text };
  },
};
