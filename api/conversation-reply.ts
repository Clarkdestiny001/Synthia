// Minimal type shim so this checks cleanly without adding @types/node as a
// dependency. Kept inline (not a separate .d.ts) because Vercel treats every
// file directly under /api as its own function route.
declare const process: { env: Record<string, string | undefined> };

// Server-side only. This is the one place in the app that reads AI provider
// keys and the one place that talks to an AI provider. The browser never sees
// a key and never calls a provider directly.
export const config = { runtime: "edge" };

// Which provider answers is decided by which key exists in the environment:
//   GROQ_API_KEY   -> Groq (Llama by default). Preferred when present.
//   GEMINI_API_KEY -> Google Gemini. Used only if there is no Groq key.
// GROQ_MODEL (optional) overrides the Groq model without a code change.
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
// If Groq says an account has no access to a model (404 model_not_found), the
// next one in this list is tried, so one missing model never breaks the chat.
const GROQ_FALLBACK_MODELS = ["openai/gpt-oss-120b", "llama-3.1-8b-instant", "openai/gpt-oss-20b"];

// Remembers which model last worked for this account, so later messages go
// straight to it instead of retrying models that returned "not available".
let lastWorkingGroqModel: string | null = null;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

const GEMINI_MODEL = "gemini-3.5-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// Same Supabase project the client already talks to. The anon key is public
// by design, so verifying a user's token with it needs no service-role key.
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

type Provider = "groq" | "gemini";

type UpstreamResult = { ok: true; text: string } | { ok: false; response: Response };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function pickProvider(): Provider | null {
  if (process.env.GROQ_API_KEY) return "groq";
  if (process.env.GEMINI_API_KEY) return "gemini";
  return null;
}

/**
 * Verifies the caller's Supabase access token (the same session AuthProvider
 * manages client-side). Returns the user's id, or null for anything invalid.
 * Plain fetch on purpose: the Supabase SDK assumes a browser.
 */
async function getAuthenticatedUserId(req: Request): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error("[api/conversation-reply] Supabase URL/anon key missing in this environment");
    return null;
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        authorization: `Bearer ${match[1]}`,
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
    console.error("[api/conversation-reply] token verification threw", error);
    return null;
  }
}

export default async function handler(req: Request): Promise<Response> {
  // Cheap capability check: tells the client whether any AI provider is set
  // up, without spending a call. Unauthenticated, reveals only a boolean.
  if (req.method === "GET") {
    return json({ configured: pickProvider() !== null });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    return await handlePost(req);
  } catch (error) {
    console.error("[api/conversation-reply] unhandled exception in POST handler", error);
    return json({ error: "Something went wrong." }, 500);
  }
}

async function handlePost(req: Request): Promise<Response> {
  // Auth first, before anything that could spend AI quota.
  const userId = await getAuthenticatedUserId(req);
  console.log("[api/conversation-reply] auth check", { authenticated: Boolean(userId) });
  if (!userId) {
    return json({ error: "Unauthorized" }, 401);
  }

  const provider = pickProvider();
  console.log("[api/conversation-reply] config check", { provider });
  if (!provider) {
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
  console.log("[api/conversation-reply] request body shape", {
    hasSystemPrompt: Boolean(body.systemPrompt),
    historyLength: history.length,
  });

  const result =
    provider === "groq"
      ? await callGroq(body.systemPrompt, history, body.userMessage)
      : await callGemini(body.systemPrompt, history, body.userMessage);

  if (!result.ok) return result.response;
  return json({ text: result.text });
}

/** Turns an upstream failure status into a code the app can explain. */
function upstreamFailure(provider: string, status: number, detail: string): UpstreamResult {
  // Log the detail server-side; never forward the provider's own error body.
  console.error(`[api/conversation-reply] ${provider} responded with an error`, status, detail);
  // 401/402/403: bad key, billing, or access problem. 429: rate limit.
  if (status === 401 || status === 402 || status === 403) {
    return { ok: false, response: json({ error: "ai_unavailable" }, 503) };
  }
  if (status === 429) {
    return { ok: false, response: json({ error: "ai_busy" }, 429) };
  }
  return { ok: false, response: json({ error: "The character couldn't respond right now." }, 502) };
}

function networkFailure(provider: string, error: unknown): UpstreamResult {
  console.error(`[api/conversation-reply] network error calling ${provider}`, error);
  return { ok: false, response: json({ error: "Couldn't reach the character brain right now." }, 502) };
}

function emptyFailure(provider: string, data: unknown): UpstreamResult {
  console.error(`[api/conversation-reply] ${provider} response had no usable text`, JSON.stringify(data));
  return { ok: false, response: json({ error: "The character didn't say anything back." }, 502) };
}

// ---------------------------------------------------------------------------
// Groq (OpenAI-compatible chat completions)
// ---------------------------------------------------------------------------
async function callGroq(
  systemPrompt: string | undefined,
  history: HistoryTurn[],
  userMessage: string
): Promise<UpstreamResult> {
  const preferred = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const ordered = [preferred, ...GROQ_FALLBACK_MODELS.filter((model) => model !== preferred)];
  const candidates = lastWorkingGroqModel
    ? [lastWorkingGroqModel, ...ordered.filter((model) => model !== lastWorkingGroqModel)]
    : ordered;

  const messages = [
    ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
    ...history.map((turn) => ({
      role: turn.role === "assistant" ? "assistant" : "user",
      content: turn.content,
    })),
    { role: "user", content: userMessage },
  ];

  let lastResult: UpstreamResult | null = null;
  for (const model of candidates) {
    const outcome = await callGroqModel(model, messages);
    if (outcome !== "model_unavailable") {
      if (outcome.ok) lastWorkingGroqModel = model;
      return outcome;
    }
    if (model === lastWorkingGroqModel) lastWorkingGroqModel = null;
    console.log("[api/conversation-reply] Groq model not available for this account, trying next", { model });
    lastResult = {
      ok: false,
      response: json({ error: "The character couldn't respond right now." }, 502),
    };
  }
  return lastResult as UpstreamResult;
}

async function callGroqModel(
  model: string,
  messages: { role: string; content: string }[]
): Promise<UpstreamResult | "model_unavailable"> {
  const apiKey = process.env.GROQ_API_KEY as string;

  // Reasoning-style models (Qwen, gpt-oss) spend part of the budget
  // "thinking", so they get a bigger cap than a plain chat model like Llama.
  const lower = model.toLowerCase();
  const maxTokens = lower.includes("qwen") || lower.includes("gpt-oss") ? 1500 : 300;

  console.log("[api/conversation-reply] calling Groq", { model });

  let response: Response;
  try {
    response = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.9,
        max_completion_tokens: maxTokens,
      }),
    });
  } catch (error) {
    return networkFailure("Groq", error);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 404 || detail.includes("model_not_found")) {
      console.error("[api/conversation-reply] Groq model_not_found", model, detail);
      return "model_unavailable";
    }
    return upstreamFailure("Groq", response.status, detail);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return emptyFailure("Groq", null);
  }

  const text = extractGroqText(data);
  return text ? { ok: true, text } : emptyFailure("Groq", data);
}

function extractGroqText(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const choices = (data as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;

  const content = (choices[0] as { message?: { content?: unknown } })?.message?.content;
  if (typeof content !== "string") return null;

  // Some models wrap their reasoning in <think>...</think>; users never see it.
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

// ---------------------------------------------------------------------------
// Gemini (kept as an option; used only when there is no Groq key)
// ---------------------------------------------------------------------------
async function callGemini(
  systemPrompt: string | undefined,
  history: HistoryTurn[],
  userMessage: string
): Promise<UpstreamResult> {
  const apiKey = process.env.GEMINI_API_KEY as string;

  const contents = [
    ...history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    { role: "user", parts: [{ text: userMessage }] },
  ];

  const requestBody = {
    contents,
    ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
    generationConfig: {
      temperature: 0.9,
      maxOutputTokens: 300,
    },
  };

  console.log("[api/conversation-reply] calling Gemini", { model: GEMINI_MODEL });

  let response: Response;
  try {
    response = await fetch(GEMINI_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    return networkFailure("Gemini", error);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    return upstreamFailure("Gemini", response.status, detail);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return emptyFailure("Gemini", null);
  }

  const text = extractGeminiText(data);
  return text ? { ok: true, text } : emptyFailure("Gemini", data);
}

function extractGeminiText(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const parts = (candidates[0] as { content?: { parts?: unknown } })?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;

  const text = (parts[0] as { text?: unknown })?.text;
  return typeof text === "string" && text.trim().length > 0 ? text : null;
}
