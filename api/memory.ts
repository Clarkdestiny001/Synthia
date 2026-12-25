// Vercel Edge Function: the two memory jobs that need a language model.
//
//   action "learn"         Looks at the newest messages of ONE chat, keeps useful notes for that chat's
//                          character, and refreshes the short running summary of the chat.
//   action "parse-import"  Turns notes the person pasted into candidates for them to review. Saves nothing.
//
// Everything else (viewing, editing, deleting, sharing, pausing) is done by the app straight against the
// database, where row level security is the rule. This function reads and writes with the PERSON'S OWN login,
// never a service key, so it can only ever touch that person's own rows. It never logs memory text.
import { providerAccess, requireEligible, type ProviderAccess } from "./_lib/policy";
import { TIMEOUTS, boundedFetchJson, fetchAuthUser } from "./_lib/providerCall";
import {
  buildImportSystem,
  buildLearnSystem,
  buildLearnUser,
  checkImportOutput,
  checkLearnOutput,
  completeJson,
  extractJsonObject,
  hasRememberCue,
  splitImportLines,
  type ExistingMemory,
  type LearnMessage,
} from "./_lib/memory";

declare const process: { env: Record<string, string | undefined> };

export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Wait for this many new messages from the person before looking at a chat, unless they asked to be remembered. */
const MIN_NEW_USER_MESSAGES = 3;
const MAX_FRESH_MESSAGES = 30;
const CONTEXT_MESSAGES = 6;
const MAX_IMPORT_CHARS = 12000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function getToken(req: Request): Promise<{ id: string; token: string } | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const user = await fetchAuthUser(SUPABASE_URL, SUPABASE_ANON_KEY, match[1], req.signal);
  return user ? { id: user.id, token: match[1] } : null;
}

/** One database call, as the person. Returns null on any failure. */
async function db<T>(token: string, method: string, path: string, body?: unknown): Promise<T | null> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: SUPABASE_ANON_KEY as string,
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      console.error("[api/memory] database call failed", { method, status: response.status });
      return null;
    }
    if (response.status === 204) return [] as unknown as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : []) as T;
  } catch (error) {
    console.error("[api/memory] database call threw", { errorName: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

async function dbRead<T>(token: string, path: string): Promise<T | null> {
  try {
    const result = await boundedFetchJson<T>(
      `${SUPABASE_URL}/rest/v1/${path}`,
      { headers: { apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}` } },
      TIMEOUTS.db
    );
    return result.ok ? result.data : null;
  } catch {
    return null;
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const user = await getToken(req);
    if (!user) return json({ error: "Unauthorized" }, 401);
    const gate = await requireEligible(req, user.id, "memory", "memory");
    if (!gate.ok) return gate.response;

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return json({ error: "Invalid request." }, 400);
    }

    // Which language model providers may see this person's text. Not enforced yet means both. Enforced means only
    // the ones the policy lists, and a provider left out is never used, not even as a backup.
    const access = providerAccess(gate.policy);
    if (body.action === "learn") return await learn(user, body, access);
    if (body.action === "parse-import") return await parseImport(body, access);
    return json({ error: "Invalid request." }, 400);
  } catch (error) {
    console.error("[api/memory] unhandled exception", { errorName: error instanceof Error ? error.name : "unknown" });
    return json({ error: "Something went wrong." }, 500);
  }
}

// ---------------------------------------------------------------------------
// learn
// ---------------------------------------------------------------------------
interface MessageRow {
  role: "user" | "character";
  content: string;
  created_at: string;
}

async function learn(user: { id: string; token: string }, body: Record<string, unknown>, access: ProviderAccess): Promise<Response> {
  // Nothing is claimed or read for a person whose providers are all restricted.
  if (!access.groq && !access.gemini) return json({ error: "age_policy", decision: "provider_restricted" }, 403);
  const sessionId = body.sessionId;
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return json({ error: "Invalid request." }, 400);
  const final = body.final === true;

  // The chat and its character come from the database, never from the request.
  const sessions = await dbRead<{ id: string; user_id: string; character_id: string }[]>(
    user.token,
    `sessions?id=eq.${sessionId}&select=id,user_id,character_id`
  );
  const session = sessions?.[0];
  if (!session || session.user_id !== user.id || !UUID.test(session.character_id)) return json({ error: "Not found." }, 404);

  const [settings, newestFirst, summaries] = await Promise.all([
    dbRead<{ collection_paused: boolean }[]>(user.token, `memory_settings?user_id=eq.${user.id}&select=collection_paused`),
    dbRead<MessageRow[]>(user.token, `messages?session_id=eq.${sessionId}&select=role,content,created_at&order=created_at.desc&limit=60`),
    dbRead<{ summary: string; open_threads: string[] | null; learned_through: string | null }[]>(
      user.token,
      `conversation_summaries?session_id=eq.${sessionId}&select=summary,open_threads,learned_through`
    ),
  ]);
  if (!newestFirst || newestFirst.length === 0) return json({ skipped: "no_messages" });

  const messages = [...newestFirst].reverse();
  const latestAt = messages[messages.length - 1].created_at;
  const paused = Boolean(settings?.[0]?.collection_paused);

  // While memory is paused nothing is learned, and what is said now is never learned later either:
  // the chat is marked as looked at up to now.
  if (paused) {
    await claim(user.token, sessionId, latestAt);
    return json({ skipped: "paused" });
  }

  const known = summaries?.[0];
  const since = known?.learned_through ?? null;
  const fresh = (list: MessageRow[], after: string | null) => list.filter((m) => !after || m.created_at > after);

  let newMessages = fresh(messages, since);
  const newUser = newMessages.filter((m) => m.role === "user");
  if (newUser.length === 0) return json({ skipped: "nothing_new" });
  const cue = newUser.some((m) => hasRememberCue(m.content));
  if (!cue && newUser.length < (final ? 1 : MIN_NEW_USER_MESSAGES)) return json({ skipped: "not_yet" });

  // Claim these messages. If another call got here first, only what is still unclaimed is left.
  const previous = await claim(user.token, sessionId, latestAt);
  if (previous === "error") return json({ error: "Memory is unavailable." }, 502);
  if (previous !== since) newMessages = fresh(messages, previous);
  if (newMessages.filter((m) => m.role === "user").length === 0) return json({ skipped: "nothing_new" });
  const release = () => restore(user.token, sessionId, previous);

  newMessages = newMessages.slice(-MAX_FRESH_MESSAGES);
  const firstFresh = messages.indexOf(newMessages[0]);
  const context = messages.slice(Math.max(0, firstFresh - CONTEXT_MESSAGES), Math.max(0, firstFresh));

  const [characters, existingRows] = await Promise.all([
    dbRead<{ name: string }[]>(user.token, `characters?id=eq.${session.character_id}&select=name`),
    dbRead<ExistingMemory[]>(
      user.token,
      `character_memories?character_id=eq.${session.character_id}&select=id,content,kind,mention_count&order=updated_at.desc&limit=80`
    ),
  ]);
  const existing = existingRows ?? [];

  const toLearn = (m: MessageRow): LearnMessage => ({ role: m.role, content: m.content });
  const text = await completeJson(
    buildLearnSystem(characters?.[0]?.name ?? "the character"),
    buildLearnUser({
      characterName: characters?.[0]?.name ?? "the character",
      now: new Date(),
      existing,
      previousSummary: known?.summary ?? "",
      previousThreads: known?.open_threads ?? [],
      context: context.map(toLearn),
      fresh: newMessages.map(toLearn),
    }),
    undefined,
    access
  );
  if (!text) {
    await release();
    return json({ error: "Memory is unavailable right now." }, 502);
  }

  const result = checkLearnOutput(
    extractJsonObject(text),
    existing,
    newMessages.filter((m) => m.role === "user").map((m) => m.content)
  );

  const counts = { added: 0, updated: 0, confirmed: 0, removed: 0 };
  const now = new Date();
  const ownerFilter = `character_id=eq.${session.character_id}`;
  const byId = new Map(existing.map((m) => [m.id, m]));

  for (const change of result.changes) {
    if (change.op === "add") {
      const expires = change.expiresDays ? new Date(now.getTime() + change.expiresDays * 86_400_000).toISOString() : null;
      const saved = await db(user.token, "POST", "character_memories", {
        user_id: user.id,
        character_id: session.character_id,
        content: change.content,
        kind: change.kind,
        importance: change.importance,
        confidence: change.confidence,
        source: "conversation",
        session_id: sessionId,
        expires_at: expires,
      });
      if (saved) counts.added += 1;
    } else if (change.op === "update") {
      const current = byId.get(change.id);
      const saved = await db(user.token, "PATCH", `character_memories?id=eq.${change.id}&${ownerFilter}`, {
        content: change.content,
        ...(change.importance !== null ? { importance: change.importance } : {}),
        ...(change.confidence !== null ? { confidence: change.confidence } : {}),
        mention_count: (current?.mention_count ?? 1) + 1,
        last_confirmed_at: now.toISOString(),
      });
      if (saved) counts.updated += 1;
    } else if (change.op === "confirm") {
      const current = byId.get(change.id);
      const saved = await db(user.token, "PATCH", `character_memories?id=eq.${change.id}&${ownerFilter}`, {
        mention_count: (current?.mention_count ?? 1) + 1,
        last_confirmed_at: now.toISOString(),
      });
      if (saved) counts.confirmed += 1;
    } else {
      const saved = await db(user.token, "DELETE", `character_memories?id=eq.${change.id}&${ownerFilter}`);
      if (saved) counts.removed += 1;
    }
  }

  if (result.summary !== null || result.openThreads.length > 0) {
    await db(user.token, "PATCH", `conversation_summaries?session_id=eq.${sessionId}`, {
      ...(result.summary !== null ? { summary: result.summary } : {}),
      open_threads: result.openThreads,
    });
  }

  // Counts only. The notes themselves never go in a log.
  console.log("[api/memory] learned", { ...counts, dropped: result.dropped, summary: result.summary !== null });
  return json({ ok: true, ...counts });
}

/** Marks a chat as looked at up to a moment. Returns where it was before, or "error". */
async function claim(token: string, sessionId: string, through: string): Promise<string | null | "error"> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/memory_claim_session`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ p_session_id: sessionId, p_through: through }),
    });
    if (!response.ok) return "error";
    const value = (await response.json()) as string | null;
    return typeof value === "string" ? value : null;
  } catch {
    return "error";
  }
}

/** Puts the "looked at up to" mark back after a failed attempt, so those messages are tried again later. */
async function restore(token: string, sessionId: string, previous: string | null): Promise<void> {
  await db(token, "PATCH", `conversation_summaries?session_id=eq.${sessionId}`, { learned_through: previous });
}

// ---------------------------------------------------------------------------
// parse-import
// ---------------------------------------------------------------------------
async function parseImport(body: Record<string, unknown>, access: ProviderAccess): Promise<Response> {
  const raw = typeof body.text === "string" ? body.text.replace(/\u0000/g, "").trim() : "";
  if (raw.length < 3) return json({ error: "Paste or choose some text first." }, 400);
  const text = raw.slice(0, MAX_IMPORT_CHARS);

  const answer = await completeJson(buildImportSystem(), `Pasted notes:\n${text}`, undefined, access);
  const parsed = answer ? extractJsonObject(answer) : null;
  const checked = parsed ? checkImportOutput(parsed) : null;
  if (checked && checked.candidates.length > 0) {
    return json({ ...checked, truncated: raw.length > MAX_IMPORT_CHARS, method: "ai" });
  }
  // No model answered, or it found nothing: fall back to one note per line, so the person can still review.
  const lines = splitImportLines(text);
  return json({ ...lines, truncated: raw.length > MAX_IMPORT_CHARS, method: "lines" });
}
