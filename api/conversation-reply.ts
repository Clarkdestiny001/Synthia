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
const GEMINI_MODEL = "gemini-3.5-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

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

  let geminiResponse: Response;
  try {
    geminiResponse = await fetch(GEMINI_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(geminiRequestBody),
    });
  } catch (error) {
    console.error("[api/conversation-reply] network error calling Gemini", error);
    return json({ error: "Couldn't reach the character brain right now." }, 502);
  }

  if (!geminiResponse.ok) {
    // Log the detail server-side for debugging; never forward Gemini's own
    // error body to the browser.
    const detail = await geminiResponse.text().catch(() => "");
    console.error("[api/conversation-reply] Gemini responded with an error", geminiResponse.status, detail);
    // 402/403: the API key's Google project has a billing or access problem.
    // 429: free-tier rate limit hit. Distinct codes let the app say so.
    if (geminiResponse.status === 402 || geminiResponse.status === 403) {
      return json({ error: "ai_unavailable" }, 503);
    }
    if (geminiResponse.status === 429) {
      return json({ error: "ai_busy" }, 429);
    }
    return json({ error: "The character couldn't respond right now." }, 502);
  }

  let data: unknown;
  try {
    data = await geminiResponse.json();
  } catch {
    console.error("[api/conversation-reply] Gemini response was not valid JSON");
    return json({ error: "Received an unreadable response." }, 502);
  }

  const text = extractText(data);
  if (!text) {
    console.error("[api/conversation-reply] Gemini response had no usable text", JSON.stringify(data));
    return json({ error: "The character didn't say anything back." }, 502);
  }

  return json({ text });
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
