// Vercel's Edge runtime exposes process.env at runtime; this is just the
// minimal type shim so it checks cleanly without adding @types/node as a
// dependency for one property. Deliberately inlined here rather than a
// separate api/global.d.ts — Vercel's zero-config convention treats every
// file directly under /api as its own function route, and a .d.ts file
// with no handler export risked breaking that build step for the whole
// directory.
declare const process: { env: Record<string, string | undefined> };

// Vercel Edge Function — runs server-side only. This is the one place in
// the whole app that reads GEMINI_API_KEY and the one place that talks to
// Gemini. The browser never sees the key and never calls Gemini directly.
export const config = { runtime: "edge" };

// Single source of truth for which model this app uses — nowhere else in
// the codebase names a Gemini model.
const GEMINI_MODEL = "gemini-3.8-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// Bounded retry policy for transient Gemini failures only. 408/429/5xx are
// the standard "safe to retry" set — a busy/overloaded model, a rate limit,
// or a momentary outage, not a request that will fail the same way forever.
// Anything else (400/401/402/403/404/...) fails immediately: retrying a bad
// request or an exhausted-credits response just burns time for the same
// outcome. 3 total attempts (1 + 2 retries) keeps worst-case added latency
// bounded for an interactive chat rather than compounding indefinitely.
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const MAX_GEMINI_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 300;
const RETRY_MAX_DELAY_MS = 2000;

// Per-attempt cap so a slow/hanging Gemini call can't eat the whole request.
// 3 attempts x 8s = 24s of fetch time, worst case — Vercel Edge Functions on
// this plan are killed at 25s with an unhandled, non-JSON platform error
// that bypasses every response below. Without this, retries made that
// *more* likely to happen, not less: this budget is what keeps the total
// (attempts + backoff) safely under that ceiling instead of racing it.
const GEMINI_ATTEMPT_TIMEOUT_MS = 6000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Aborts the request if it hasn't responded within `timeoutMs`, so a slow
 *  Gemini attempt fails fast into the retry logic instead of stalling. */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Full jitter: a random delay up to the exponential cap for this attempt
 *  number, so concurrent requests retrying at once don't all land on Gemini
 *  in the same instant. */
function backoffDelayMs(attempt: number): number {
  const cap = Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** attempt);
  return Math.random() * cap;
}

type GeminiResult =
  | { ok: true; text: string }
  | { ok: false; kind: "network" }
  | { ok: false; kind: "http_error"; status: number; detail: string }
  | { ok: false; kind: "invalid_json"; status: number }
  | { ok: false; kind: "no_text"; status: number };

/**
 * Calls Gemini, retrying only on the transient statuses above (or a network-
 * level failure, treated the same way — a connection blip is exactly the
 * kind of thing this policy exists for). A non-retryable status, or running
 * out of attempts, returns immediately with the last outcome. The response
 * body is read at most once per attempt either way, so nothing downstream
 * needs to touch the raw Response again.
 */
async function callGeminiWithRetry(apiKey: string, requestBody: unknown): Promise<GeminiResult> {
  let lastFailure: GeminiResult = { ok: false, kind: "network" };

  for (let attempt = 0; attempt < MAX_GEMINI_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      const delay = backoffDelayMs(attempt - 1);
      console.log("[api/conversation-reply] retrying Gemini call", { attempt: attempt + 1, delayMs: Math.round(delay) });
      await sleep(delay);
    }

    let response: Response;
    try {
      response = await fetchWithTimeout(
        GEMINI_URL,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(requestBody),
        },
        GEMINI_ATTEMPT_TIMEOUT_MS
      );
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "AbortError";
      console.error(
        timedOut ? "[api/conversation-reply] Gemini attempt timed out" : "[api/conversation-reply] network error calling Gemini",
        { attempt: attempt + 1, timeoutMs: GEMINI_ATTEMPT_TIMEOUT_MS },
        timedOut ? undefined : error
      );
      lastFailure = { ok: false, kind: "network" };
      continue; // always retried, subject to the same attempt cap
    }

    if (response.ok) {
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        return { ok: false, kind: "invalid_json", status: response.status };
      }
      const text = extractText(data);
      return text ? { ok: true, text } : { ok: false, kind: "no_text", status: response.status };
    }

    const detail = await response.text().catch(() => "");

    if (!RETRYABLE_STATUSES.has(response.status)) {
      console.error("[api/conversation-reply] Gemini responded with a non-retryable error", response.status, detail);
      return { ok: false, kind: "http_error", status: response.status, detail };
    }

    console.error("[api/conversation-reply] Gemini responded with a transient error", response.status, detail.slice(0, 300));
    lastFailure = { ok: false, kind: "http_error", status: response.status, detail };
  }

  return lastFailure;
}

// Same Supabase project the client already talks to. The anon key is
// public by design (it's already in the client bundle) — verifying a
// user's token with it needs no service-role key at all. Vercel exposes
// every configured env var to serverless functions regardless of the
// VITE_ prefix, so no separate server-only copies need to be added.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

interface ReplyRequestBody {
  systemPrompt?: string;
  history?: HistoryTurn[];
  userMessage?: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Verifies the caller's Supabase access token — the same session
 * AuthProvider already manages client-side, not a second auth system.
 * Returns the authenticated user's id, or null for anything invalid.
 *
 * Deliberately plain fetch, no @supabase/supabase-js here: the SDK's
 * client assumes a browser (it tries to touch localStorage for session
 * persistence) and that caused an uncaught crash in this Edge runtime even
 * with persistence explicitly disabled. GoTrue's REST API is what the SDK
 * calls internally anyway — hitting it directly removes that whole class
 * of risk. The Gemini call two functions down uses the same plain-fetch
 * approach and has never had this problem.
 */
async function getAuthenticatedUserId(req: Request): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error("[api/conversation-reply] Supabase URL/anon key missing in this environment");
    return null;
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const token = match[1];

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
      },
    });

    if (!response.ok) {
      console.log("[api/conversation-reply] token verification rejected", { status: response.status });
      return null;
    }

    const data = (await response.json()) as { id?: unknown };
    return typeof data.id === "string" ? data.id : null;
  } catch (error) {
    // Never let an unexpected throw here become an opaque platform 502 —
    // log just enough to debug, expose nothing, and treat it as "not
    // authenticated" rather than crashing the whole function.
    console.error("[api/conversation-reply] token verification threw", error);
    return null;
  }
}

export default async function handler(req: Request): Promise<Response> {
  // Cheap, side-effect-free capability check — lets the client know
  // whether the real provider is configured at all, without spending a
  // Gemini call or touching a conversation. Used to fall back to the mock
  // layer only when Gemini genuinely isn't set up yet (e.g. GEMINI_API_KEY
  // hasn't been added to this Vercel project's environment variables).
  // Deliberately unauthenticated and deliberately reveals nothing beyond
  // a boolean — no key, no error detail, no way to tell *why* it's false.
  if (req.method === "GET") {
    return json({ configured: Boolean(process.env.GEMINI_API_KEY) });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    return await handlePost(req);
  } catch (error) {
    // Last-resort safety net: this is exactly the class of bug that caused
    // the 502 this file was fixed for (an exception thrown before any
    // outgoing request was ever made). Anything unexpected now becomes a
    // controlled, logged 500 instead of an opaque platform-level failure.
    console.error("[api/conversation-reply] unhandled exception in POST handler", error);
    return json({ error: "Something went wrong." }, 500);
  }
}

async function handlePost(req: Request): Promise<Response> {
  // Auth is checked before anything else in the POST path — before the
  // GEMINI_API_KEY check, before touching the request body, and long
  // before any network call to Gemini. An unauthenticated caller never
  // reaches the code that would spend Gemini quota.
  const userId = await getAuthenticatedUserId(req);
  console.log("[api/conversation-reply] auth check", { authenticated: Boolean(userId) });
  if (!userId) {
    return json({ error: "Unauthorized" }, 401);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  console.log("[api/conversation-reply] config check", { hasGeminiKey: Boolean(apiKey), model: GEMINI_MODEL });
  if (!apiKey) {
    // Distinct status so the client can tell "not configured" apart from
    // "configured but failed" — only the former is safe to quietly treat
    // as "fall back to mock."
    return json({ error: "not_configured" }, 503);
  }

  let body: ReplyRequestBody;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  console.log("[api/conversation-reply] request body shape", {
    hasSystemPrompt: Boolean(body.systemPrompt),
    historyLength: Array.isArray(body.history) ? body.history.length : 0,
    hasUserMessage: Boolean(body.userMessage),
  });

  if (!body.userMessage || typeof body.userMessage !== "string") {
    return json({ error: "Invalid request." }, 400);
  }

  const history = Array.isArray(body.history) ? body.history : [];

  const contents = [
    ...history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    { role: "user", parts: [{ text: body.userMessage }] },
  ];

  const geminiRequestBody = {
    contents,
    ...(body.systemPrompt ? { systemInstruction: { parts: [{ text: body.systemPrompt }] } } : {}),
    generationConfig: {
      temperature: 0.9,
      maxOutputTokens: 300,
    },
  };

  const geminiUrl = new URL(GEMINI_URL);
  console.log("[api/conversation-reply] calling Gemini", { host: geminiUrl.hostname, path: geminiUrl.pathname });

  const result = await callGeminiWithRetry(apiKey, geminiRequestBody);

  if (!result.ok) {
    // Same response format as before in every case: a generic message,
    // Gemini's own error text never forwarded to the browser.
    if (result.kind === "network") {
      return json({ error: "Couldn't reach the character brain right now." }, 502);
    }
    if (result.kind === "invalid_json") {
      return json({ error: "Received an unreadable response." }, 502);
    }
    if (result.kind === "no_text") {
      return json({ error: "The character didn't say anything back." }, 502);
    }
    return json({ error: "The character couldn't respond right now." }, 502);
  }

  return json({ text: result.text });
}

function extractText(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const parts = (candidates[0] as { content?: { parts?: unknown } })?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;

  const text = (parts[0] as { text?: unknown })?.text;
  return typeof text === "string" && text.trim().length > 0 ? text : null;
}
