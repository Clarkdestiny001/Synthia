import { supabase } from "../lib/supabase";
import type { LLMProvider } from "./llm-provider.interface";
import { tr } from "../i18n/store";

const ENDPOINT = "/api/conversation-reply";

/** An error whose message is safe and clear enough to show to the user. */
export class ProviderError extends Error {}

/** Turns a failed status and server error code into a message that is safe to show. */
function errorFor(status: number, code: string): ProviderError {
  if (status === 401) return new ProviderError(tr("chat.err.sessionExpired"));
  if (code === "chat_restricted") return new ProviderError(tr("safety.sendBlocked"));
  if (code === "ai_unavailable") return new ProviderError(tr("chat.err.aiUnavailable"));
  if (code === "ai_busy") return new ProviderError(tr("chat.err.aiBusy"));
  if (status === 404) return new ProviderError(tr("chat.err.convNotFound"));
  return new ProviderError(tr("chat.err.noReply"));
}

/**
 * Cached for the lifetime of the page load, one cheap capability check
 * instead of one per message. Resolves false on any error, so a network
 * hiccup degrades to the mock layer rather than blocking sending.
 */
let configuredCheck: Promise < boolean > | null = null;

/** Whether the server actually has GEMINI_API_KEY set. Doesn't call Gemini. */
export function isGeminiConfigured(): Promise < boolean > {
  if (!configuredCheck) {
    configuredCheck = fetch(ENDPOINT, { method: "GET" })
      .then((response) => (response.ok ? response.json() : { configured: false }))
      .then((data: { configured ? : boolean }) => Boolean(data?.configured))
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
  async generateReply({ sessionId, userMessageId, timeZone }) {
    // Same session AuthProvider already manages, the server verifies this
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
        body: JSON.stringify({ sessionId, userMessageId, timeZone }),
      });
    } catch {
      throw new ProviderError(tr("auth.err.network"));
    }
    
    // Long code replies are kept alive while they are written, so their errors arrive inside a 200 response
    // with the original status in `failedStatus`. Ordinary errors keep their real status as before.
    if (!response.ok) {
      // Never silently swallowed into a fake reply, always a real error.
      const errorBody = (await response.json().catch(() => null)) as { error ? : unknown } | null;
      throw errorFor(response.status, typeof errorBody?.error === "string" ? errorBody.error : "");
    }
    
    const data = (await response.json().catch(() => null)) as { text ? : unknown;error ? : unknown;failedStatus ? : unknown } | null;
    if (data && typeof data.error === "string" && typeof data.failedStatus === "number") {
      throw errorFor(data.failedStatus, data.error);
    }
    if (!data || typeof data.text !== "string" || data.text.trim().length === 0) {
      throw new ProviderError(tr("chat.err.emptyReply"));
    }
    
    return { text: data.text };
  },
};