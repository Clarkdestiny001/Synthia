import { createClient } from "@supabase/supabase-js";

// Vercel Edge Function — runs server-side only. This is the one place in
// the whole app that reads GEMINI_API_KEY and the one place that talks to
// Gemini. The browser never sees the key and never calls Gemini directly.
export const config = { runtime: "edge" };

// Single source of truth for which model this app uses — nowhere else in
// the codebase names a Gemini model.
const GEMINI_MODEL = "gemini-3.8-flash";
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
 */
async function getAuthenticatedUserId(req: Request): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;

  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const token = match[1];
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;

  return data.user.id;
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

  // Auth is checked before anything else in the POST path — before the
  // GEMINI_API_KEY check, before touching the request body, and long
  // before any network call to Gemini. An unauthenticated caller never
  // reaches the code that would spend Gemini quota.
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    return json({ error: "Unauthorized" }, 401);
  }

  const apiKey = process.env.GEMINI_API_KEY;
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
