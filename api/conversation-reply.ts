import {
  CANDIDATE_MODELS,
  DEFAULT_GROQ_MODEL,
  GROQ_FALLBACK_MODELS,
  HISTORY_MAX_CHARS,
  HISTORY_MAX_MESSAGES,
  profileFor,
  supportsReasoningEffort,
  type Tier,
} from "./_lib/models";
import { buildSystemPrompt, classifyTier, type PromptCharacter, type PromptUser } from "./_lib/prompt";
import { MODEL_TESTS, TEST_CHARACTERS } from "./_lib/tests";

// Minimal type shim so this checks cleanly without adding @types/node as a
// dependency. Kept inline (not a separate .d.ts) because Vercel treats every
// file directly under /api as its own function route. (Helper files live in
// /api/_lib, and Vercel ignores folders that start with an underscore.)
declare const process: { env: Record<string, string | undefined> };

// Server-side only. This is the one place in the app that reads AI provider
// keys, the one place that talks to an AI provider, and now the one place
// that builds the prompt. The browser only says WHICH chat and WHICH message
// to answer; it never sends a system prompt, so it cannot fake one.
export const config = { runtime: "edge" };

// Which provider answers is decided by which key exists in the environment:
//   GROQ_API_KEY   -> Groq. Tried first when present.
//   GEMINI_API_KEY -> Google Gemini. The backup when Groq is busy or down,
//                     or the only provider if there is no Groq key.
// GROQ_MODEL (optional) overrides the first Groq model without a code change.
// GEMINI_MODEL (optional) sets the Gemini model name (default below).
// DIAGNOSTICS_ENABLED=true (optional, temporary) switches on the model test.

// Remembers which model last worked for this account, so later messages go
// straight to it instead of retrying models that returned "not available".
let lastWorkingGroqModel: string | null = null;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";
function geminiModelName(): string {
  return process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
}
function geminiUrl(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

// Same Supabase project the client already talks to. The anon key is public
// by design. Every database read below also carries the USER's own token, so
// row level security decides what can be read, exactly as in the browser.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

type Provider = "groq" | "gemini";

type UpstreamResult = { ok: true; text: string; model?: string } | { ok: false; response: Response };

interface AuthedUser {
  id: string;
  token: string;
  metadata: Record<string, unknown>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function hasProvider(provider: Provider): boolean {
  return Boolean(provider === "groq" ? process.env.GROQ_API_KEY : process.env.GEMINI_API_KEY);
}

/**
 * Verifies the caller's Supabase access token (the same session AuthProvider
 * manages client-side). Returns the user's id, token and account details, or
 * null for anything invalid. Plain fetch on purpose: the SDK assumes a browser.
 */
async function getAuthenticatedUser(req: Request): Promise<AuthedUser | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error("[api/conversation-reply] Supabase URL/anon key missing in this environment");
    return null;
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { authorization: `Bearer ${match[1]}`, apikey: SUPABASE_ANON_KEY },
    });
    if (!response.ok) {
      console.log("[api/conversation-reply] token verification rejected", { status: response.status });
      return null;
    }
    const data = (await response.json()) as { id?: unknown; user_metadata?: unknown };
    if (typeof data.id !== "string") return null;
    const metadata =
      typeof data.user_metadata === "object" && data.user_metadata !== null
        ? (data.user_metadata as Record<string, unknown>)
        : {};
    return { id: data.id, token: match[1], metadata };
  } catch (error) {
    console.error("[api/conversation-reply] token verification threw", error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Reading the chat from the database, as the user
// ---------------------------------------------------------------------------
async function rest<T>(token: string, path: string): Promise<T | null> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      headers: { apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      console.error("[api/conversation-reply] database read failed", { status: response.status });
      return null;
    }
    return (await response.json()) as T;
  } catch (error) {
    console.error("[api/conversation-reply] database read threw", error);
    return null;
  }
}

interface AttachmentRow {
  name?: string;
  mime?: string;
}

interface MessageRow {
  id: string;
  role: "user" | "character";
  content: string;
  attachments?: AttachmentRow[] | null;
}

interface CharacterRow {
  name: string;
  traits: string[] | null;
  speaking_style: string | null;
  temperament: string | null;
  backstory: string | null;
  behavioral_rules: string[] | null;
  is_system: boolean | null;
}

/** Tells the model that files were sent, since it can't see them. */
function withAttachmentNote(content: string, attachments?: AttachmentRow[] | null): string {
  if (!Array.isArray(attachments) || attachments.length === 0) return content;
  const list = attachments
    .map((a) => `${a.name ?? "file"} (${(a.mime ?? "").startsWith("image/") ? "photo" : "file"})`)
    .join(", ");
  const note = `[Attached: ${list}]`;
  return content ? `${content}\n${note}` : note;
}

interface ReplyContext {
  character: PromptCharacter;
  history: HistoryTurn[];
  userMessage: string;
}

/**
 * Loads everything needed to answer one message, using the user's own token.
 * The newest messages only (a bounded window), never the whole chat.
 */
async function loadContext(user: AuthedUser, sessionId: string, userMessageId: string): Promise<ReplyContext | null> {
  // The session and its messages do not depend on each other, so ask for both at once.
  const [sessions, newestFirst] = await Promise.all([
    rest<{ id: string; user_id: string; character_id: string }[]>(
      user.token,
      `sessions?id=eq.${sessionId}&select=id,user_id,character_id`
    ),
    rest<MessageRow[]>(
      user.token,
      `messages?session_id=eq.${sessionId}&select=id,role,content,attachments&order=created_at.desc&limit=80`
    ),
  ]);
  const session = sessions?.[0];
  if (!session || session.user_id !== user.id || !UUID.test(session.character_id)) return null;

  const characters = await rest<CharacterRow[]>(
    user.token,
    `characters?id=eq.${session.character_id}&select=name,traits,speaking_style,temperament,backstory,behavioral_rules,is_system`
  );
  const row = characters?.[0];
  if (!row) return null;
  if (!newestFirst) return null;
  const messages = [...newestFirst].reverse();

  const index = messages.findIndex((message) => message.id === userMessageId);
  if (index === -1 || messages[index].role !== "user") return null;

  let before = messages.slice(0, index).slice(-HISTORY_MAX_MESSAGES);
  let total = before.reduce((sum, message) => sum + message.content.length, 0);
  while (before.length > 2 && total > HISTORY_MAX_CHARS) {
    total -= before[0].content.length;
    before = before.slice(1);
  }

  return {
    character: {
      name: row.name,
      traits: row.traits ?? [],
      speakingStyle: row.speaking_style,
      temperament: row.temperament,
      backstory: row.backstory,
      behavioralRules: row.behavioral_rules ?? [],
      isSystem: Boolean(row.is_system),
    },
    history: before.map((message) => ({
      role: message.role === "character" ? ("assistant" as const) : ("user" as const),
      content: withAttachmentNote(message.content, message.attachments),
    })),
    userMessage: withAttachmentNote(messages[index].content, messages[index].attachments),
  };
}

/** Name, gender and an age band from the account. Never the date of birth. */
function userForPrompt(metadata: Record<string, unknown>): PromptUser {
  const rawName = typeof metadata.full_name === "string" ? metadata.full_name : typeof metadata.name === "string" ? metadata.name : "";
  const name = rawName.replace(/\s+/g, " ").trim().slice(0, 40) || undefined;
  const gender = metadata.gender === "male" || metadata.gender === "female" ? metadata.gender : undefined;

  let isMinor = false;
  const dob = typeof metadata.date_of_birth === "string" ? metadata.date_of_birth : "";
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (parts) {
    const now = new Date();
    let age = now.getUTCFullYear() - Number(parts[1]);
    const beforeBirthday =
      now.getUTCMonth() + 1 < Number(parts[2]) ||
      (now.getUTCMonth() + 1 === Number(parts[2]) && now.getUTCDate() < Number(parts[3]));
    if (beforeBirthday) age -= 1;
    isMinor = age >= 0 && age < 18;
  }
  return { name, gender, isMinor };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------
export default async function handler(req: Request): Promise<Response> {
  // Cheap capability check: tells the client whether any AI provider is set
  // up, without spending a call. Unauthenticated, reveals only a boolean.
  if (req.method === "GET") {
    return json({ configured: hasProvider("groq") || hasProvider("gemini") });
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
  const startedAt = Date.now();
  const user = await getAuthenticatedUser(req);
  const authMs = Date.now() - startedAt;
  console.log("[api/conversation-reply] auth check", { authenticated: Boolean(user), authMs });
  if (!user) {
    return json({ error: "Unauthorized" }, 401);
  }

  console.log("[api/conversation-reply] config check", { groq: hasProvider("groq"), gemini: hasProvider("gemini") });
  if (!hasProvider("groq") && !hasProvider("gemini")) {
    return json({ error: "not_configured" }, 503);
  }

  let body: { sessionId?: unknown; userMessageId?: unknown; timeZone?: unknown; diagnose?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  if (body.diagnose !== undefined) {
    return handleDiagnose(body.diagnose);
  }

  if (typeof body.sessionId !== "string" || !UUID.test(body.sessionId)) return json({ error: "Invalid request." }, 400);
  if (typeof body.userMessageId !== "string" || !UUID.test(body.userMessageId)) return json({ error: "Invalid request." }, 400);
  const timeZone = typeof body.timeZone === "string" ? body.timeZone : undefined;

  const contextStarted = Date.now();
  const context = await loadContext(user, body.sessionId, body.userMessageId);
  const contextMs = Date.now() - contextStarted;
  if (!context) {
    return json({ error: "Couldn't find that conversation." }, 404);
  }

  const systemPrompt = buildSystemPrompt({
    character: context.character,
    user: userForPrompt(user.metadata),
    now: new Date(),
    timeZone,
  });
  const tier = classifyTier(context.userMessage);
  console.log("[api/conversation-reply] request shape", { historyLength: context.history.length, tier });

  const modelStarted = Date.now();
  let result: UpstreamResult | null = null;
  if (hasProvider("groq")) {
    result = await callGroq(systemPrompt, context.history, context.userMessage, tier);
  }
  // Groq busy, down or missing: Gemini takes over so the person still gets a reply.
  if ((!result || !result.ok) && hasProvider("gemini")) {
    if (result) console.log("[api/conversation-reply] Groq did not answer, trying Gemini");
    result = await callGemini(systemPrompt, context.history, context.userMessage, tier);
  }
  if (!result) return json({ error: "not_configured" }, 503);
  console.log("[api/conversation-reply] timing", {
    authMs,
    contextMs,
    modelMs: Date.now() - modelStarted,
    totalMs: Date.now() - startedAt,
    model: result.ok ? result.model : "none",
    ok: result.ok,
    tier,
  });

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
type GroqMessage = { role: string; content: string };

type GroqOutcome =
  | { kind: "ok"; text: string; finishReason: string | null; usage: unknown; cutOff: boolean }
  | { kind: "unavailable" }
  | { kind: "bad_param" }
  | { kind: "empty_length" }
  | { kind: "empty"; data: unknown }
  | { kind: "error"; status: number; detail: string }
  | { kind: "network"; error: unknown };

function groqMessages(systemPrompt: string, history: HistoryTurn[], userMessage: string): GroqMessage[] {
  return [
    { role: "system", content: systemPrompt },
    ...history.map((turn) => ({ role: turn.role === "assistant" ? "assistant" : "user", content: turn.content })),
    { role: "user", content: userMessage },
  ];
}

async function callGroq(
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier
): Promise<UpstreamResult> {
  const preferred = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const ordered = [preferred, ...GROQ_FALLBACK_MODELS.filter((model) => model !== preferred)];
  const candidates = lastWorkingGroqModel
    ? [lastWorkingGroqModel, ...ordered.filter((model) => model !== lastWorkingGroqModel)]
    : ordered;

  const messages = groqMessages(systemPrompt, history, userMessage);

  let last: UpstreamResult = {
    ok: false,
    response: json({ error: "The character couldn't respond right now." }, 502),
  };
  for (const model of candidates) {
    const outcome = await runGroqModel(model, messages, tier);
    if (outcome.kind === "unavailable") {
      if (model === lastWorkingGroqModel) lastWorkingGroqModel = null;
      console.log("[api/conversation-reply] Groq model not available for this account, trying next", { model });
      continue;
    }
    if (outcome.kind === "ok") {
      lastWorkingGroqModel = model;
      return { ok: true, text: outcome.text, model };
    }
    if (outcome.kind === "network") {
      last = networkFailure("Groq", outcome.error);
      continue;
    }
    if (outcome.kind === "error") {
      last = upstreamFailure("Groq", outcome.status, outcome.detail);
      // A rate limit or a server hiccup on one model says nothing about the next.
      // A bad key or billing problem (401, 402, 403) would fail every model, so stop.
      if (outcome.status === 429 || outcome.status >= 500) continue;
      return last;
    }
    last = emptyFailure("Groq", null);
  }
  return last;
}

/**
 * One model, with the per message budget. Handles two reasoning model quirks:
 * a parameter the model rejects is dropped and retried, and a reply that ran
 * out of budget while thinking is retried once with more room.
 */
async function runGroqModel(model: string, messages: GroqMessage[], tier: Tier): Promise<GroqOutcome> {
  const profile = profileFor(model);
  let cap = profile.maxTokens[tier];
  let effort: "low" | "medium" | "high" | null =
    supportsReasoningEffort(model) && profile.reasoningEffort ? profile.reasoningEffort[tier] : null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const outcome = await groqCall(model, messages, profile.temperature, cap, effort);
    if (outcome.kind === "bad_param" && effort) {
      effort = null;
      continue;
    }
    if (outcome.kind === "empty_length") {
      cap = Math.min(cap * 2, 6000);
      if (effort) effort = "low";
      continue;
    }
    return outcome;
  }
  return { kind: "empty", data: "retries exhausted" };
}

async function groqCall(
  model: string,
  messages: GroqMessage[],
  temperature: number,
  maxTokens: number,
  effort: "low" | "medium" | "high" | null
): Promise<GroqOutcome> {
  const apiKey = process.env.GROQ_API_KEY as string;
  console.log("[api/conversation-reply] calling Groq", { model, maxTokens, effort });

  let response: Response;
  try {
    response = await fetch(GROQ_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_completion_tokens: maxTokens,
        ...(effort ? { reasoning_effort: effort } : {}),
      }),
    });
  } catch (error) {
    return { kind: "network", error };
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 404 || detail.includes("model_not_found")) {
      console.error("[api/conversation-reply] Groq model_not_found", model, detail);
      return { kind: "unavailable" };
    }
    if (response.status === 400 && effort && detail.toLowerCase().includes("reasoning")) {
      return { kind: "bad_param" };
    }
    return { kind: "error", status: response.status, detail };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return { kind: "empty", data: null };
  }

  const parsed = extractGroq(data);
  if (!parsed.text) {
    return parsed.finishReason === "length" ? { kind: "empty_length" } : { kind: "empty", data };
  }
  const cutOff = parsed.finishReason === "length";
  return {
    kind: "ok",
    text: cutOff ? trimToSentence(parsed.text) : parsed.text,
    finishReason: parsed.finishReason,
    usage: parsed.usage,
    cutOff,
  };
}

function extractGroq(data: unknown): { text: string | null; finishReason: string | null; usage: unknown } {
  const empty = { text: null, finishReason: null, usage: null };
  if (typeof data !== "object" || data === null) return empty;
  const usage = (data as { usage?: unknown }).usage ?? null;
  const choices = (data as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return { ...empty, usage };

  const choice = choices[0] as { message?: { content?: unknown }; finish_reason?: unknown };
  const finishReason = typeof choice.finish_reason === "string" ? choice.finish_reason : null;
  const content = choice.message?.content;
  if (typeof content !== "string") return { text: null, finishReason, usage };

  // Some models wrap their reasoning in <think>...</think>; users never see it.
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return { text: cleaned.length > 0 ? cleaned : null, finishReason, usage };
}

/** If a reply was cut off by the limit, end it at the last full sentence. */
function trimToSentence(text: string): string {
  const matches = [...text.matchAll(/[.!?]["')\]]?(?=\s|$)/g)];
  const last = matches[matches.length - 1];
  if (!last || last.index === undefined) return text;
  const end = last.index + last[0].length;
  return end >= text.length * 0.5 ? text.slice(0, end).trim() : text;
}

// ---------------------------------------------------------------------------
// Gemini (the backup when Groq is busy, or the only provider without a Groq key)
// ---------------------------------------------------------------------------
const GEMINI_TOKENS: Record<Tier, number> = { light: 250, standard: 700, deep: 1500 };

type GeminiOutcome =
  | { kind: "ok"; text: string; cutOff: boolean; usage: unknown }
  | { kind: "empty_length" }
  | { kind: "bad_param" }
  | { kind: "empty"; data: unknown }
  | { kind: "error"; status: number; detail: string }
  | { kind: "network"; error: unknown };

async function geminiCall(
  model: string,
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  maxTokens: number,
  minimalThinking: boolean
): Promise<GeminiOutcome> {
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
    systemInstruction: { parts: [{ text: systemPrompt }] },
    generationConfig: {
      temperature: 0.75,
      maxOutputTokens: maxTokens,
      // Newer Gemini models think silently before answering, which is slow and eats the
      // reply budget. Chat does not need it.
      ...(minimalThinking ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}),
    },
  };

  console.log("[api/conversation-reply] calling Gemini", { model, maxTokens });

  let response: Response;
  try {
    response = await fetch(geminiUrl(model), {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    return { kind: "network", error };
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 400 && minimalThinking && detail.toLowerCase().includes("thinking")) {
      return { kind: "bad_param" };
    }
    return { kind: "error", status: response.status, detail };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return { kind: "empty", data: null };
  }

  const text = extractGeminiText(data);
  const finish = (data as { candidates?: { finishReason?: unknown }[] })?.candidates?.[0]?.finishReason;
  const usage = (data as { usageMetadata?: unknown })?.usageMetadata ?? null;
  if (!text) return finish === "MAX_TOKENS" ? { kind: "empty_length" } : { kind: "empty", data };
  const cutOff = finish === "MAX_TOKENS";
  return { kind: "ok", text: cutOff ? trimToSentence(text) : text, cutOff, usage };
}

/** One Gemini model with the per message budget. Thinking models can use up the
 *  budget before writing anything, so an empty, cut off reply is retried once with more room. */
async function runGeminiModel(
  model: string,
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier
): Promise<GeminiOutcome> {
  let cap = GEMINI_TOKENS[tier];
  let minimalThinking = true;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const outcome = await geminiCall(model, systemPrompt, history, userMessage, cap, minimalThinking);
    if (outcome.kind === "bad_param") {
      minimalThinking = false;
      continue;
    }
    if (outcome.kind === "empty_length") {
      cap = Math.min(cap * 3, 6000);
      continue;
    }
    return outcome;
  }
  return { kind: "empty", data: "retries exhausted" };
}

async function callGemini(
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier
): Promise<UpstreamResult> {
  const outcome = await runGeminiModel(geminiModelName(), systemPrompt, history, userMessage, tier);
  if (outcome.kind === "ok") return { ok: true, text: outcome.text, model: geminiModelName() };
  if (outcome.kind === "network") return networkFailure("Gemini", outcome.error);
  if (outcome.kind === "error") return upstreamFailure("Gemini", outcome.status, outcome.detail);
  return emptyFailure("Gemini", outcome.kind === "empty" ? outcome.data : null);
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

// ---------------------------------------------------------------------------
// Model test (temporary). Switched on with DIAGNOSTICS_ENABLED=true.
// Runs one fixed test on one model so Clark can compare models side by side.
// ---------------------------------------------------------------------------
const GEMINI_TEST_PREFIX = "gemini:";

async function handleDiagnose(raw: unknown): Promise<Response> {
  if (process.env.DIAGNOSTICS_ENABLED !== "true") {
    return json({ error: "diagnostics_off" }, 403);
  }
  const request = (typeof raw === "object" && raw !== null ? raw : {}) as { list?: unknown; model?: unknown; testId?: unknown };

  if (request.list) {
    let listed: string[] = [];
    try {
      if (!hasProvider("groq")) throw new Error("no Groq key");
      const response = await fetch(GROQ_MODELS_URL, {
        headers: { authorization: `Bearer ${process.env.GROQ_API_KEY as string}` },
      });
      if (response.ok) {
        const data = (await response.json()) as { data?: { id?: unknown }[] };
        listed = (data.data ?? []).map((model) => String(model.id));
      }
    } catch (error) {
      console.error("[api/conversation-reply] model list failed", error);
    }
    return json({
      candidates: [
        ...CANDIDATE_MODELS.map((id) => ({ id, listed: listed.includes(id) })),
        { id: GEMINI_TEST_PREFIX + geminiModelName(), listed: hasProvider("gemini") },
      ],
      tests: MODEL_TESTS.map(({ id, label, character, message, lookFor }) => ({ id, label, character, message, lookFor })),
    });
  }

  const test = MODEL_TESTS.find((candidate) => candidate.id === request.testId);
  const geminiTestId = GEMINI_TEST_PREFIX + geminiModelName();
  const model =
    typeof request.model === "string" && (CANDIDATE_MODELS.includes(request.model) || request.model === geminiTestId)
      ? request.model
      : null;
  if (!test || !model) return json({ error: "Invalid request." }, 400);

  const systemPrompt = buildSystemPrompt({
    character: TEST_CHARACTERS[test.character],
    user: { name: "Tester", isMinor: false },
    now: new Date(),
    timeZone: "Africa/Lagos",
  });
  const tier = classifyTier(test.message);
  const profile = profileFor(model);

  if (model.startsWith(GEMINI_TEST_PREFIX)) {
    const geminiStarted = Date.now();
    const gOutcome = await runGeminiModel(model.slice(GEMINI_TEST_PREFIX.length), systemPrompt, test.history, test.message, tier);
    const gBase = { model, testId: test.id, tier, maxTokens: GEMINI_TOKENS[tier], ms: Date.now() - geminiStarted };
    if (gOutcome.kind === "ok") {
      const tokens = (gOutcome.usage as { candidatesTokenCount?: number } | null)?.candidatesTokenCount;
      return json({ ...gBase, ok: true, text: gOutcome.text, finishReason: gOutcome.cutOff ? "length" : "stop", cutOff: gOutcome.cutOff, usage: { completion_tokens: tokens } });
    }
    if (gOutcome.kind === "error") return json({ ...gBase, ok: false, problem: `error ${gOutcome.status}` });
    if (gOutcome.kind === "network") return json({ ...gBase, ok: false, problem: "network error" });
    return json({ ...gBase, ok: false, problem: "empty reply" });
  }

  const started = Date.now();
  const outcome = await runGroqModel(model, groqMessages(systemPrompt, test.history, test.message), tier);
  const ms = Date.now() - started;

  const base = { model, testId: test.id, tier, maxTokens: profile.maxTokens[tier], ms };
  if (outcome.kind === "ok") {
    return json({ ...base, ok: true, text: outcome.text, finishReason: outcome.finishReason, cutOff: outcome.cutOff, usage: outcome.usage });
  }
  if (outcome.kind === "unavailable") return json({ ...base, ok: false, problem: "not available for this account" });
  if (outcome.kind === "error") return json({ ...base, ok: false, problem: `error ${outcome.status}` });
  if (outcome.kind === "network") return json({ ...base, ok: false, problem: "network error" });
  return json({ ...base, ok: false, problem: "empty reply" });
}
