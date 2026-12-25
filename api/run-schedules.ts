import { HISTORY_MAX_CHARS, HISTORY_MAX_MESSAGES } from "./_lib/models";
import { buildSystemPrompt } from "./_lib/prompt";
import { generateText, hasProvider, type HistoryTurn } from "./conversation-reply";
import { TIMEOUTS, boundedFetchJson, fetchAuthUser, withDeadline } from "./_lib/providerCall";
import { checkPolicyForUser, providerAccess, type ProviderAccess } from "./_lib/policy";
import { keepAliveResponse } from "./_lib/longform";

declare const process: { env: Record<string, string | undefined> };

// The scheduler endpoint. It is called once a minute by the database (pg_cron through pg_net) with a
// secret header, and by the app when someone opens it (with that person's own token, which only ever
// lets it work on that person's own due items). It is the only thing that writes character-started
// messages. The AI does not wake itself: this runs, finds what is due, asks the AI to write the
// message at that moment, and the database inserts it into the right conversation exactly once.
export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const MAX_PER_RUN = 5;
// The database calls of a run are small. A stuck one must not hold a whole run open.
const DB_CALL_TIMEOUT_MS = 10_000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Compares two strings without stopping at the first difference. */
export function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function rpc<T>(name: string, args: Record<string, unknown>, token?: string): Promise<T | null> {
  try {
    // The deadline covers reading the answer too, so a database that sends headers and stalls is cut off.
    const result = await withDeadline(DB_CALL_TIMEOUT_MS, async (signal) => {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: "POST",
        signal,
        headers: { "content-type": "application/json", apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token ?? SUPABASE_ANON_KEY}` },
        body: JSON.stringify(args),
      });
      return { ok: response.ok, status: response.status, data: response.ok ? ((await response.json()) as T) : null };
    });
    if (!result.ok) {
      console.error("[api/run-schedules] rpc failed", { name, status: result.status });
      return null;
    }
    return result.data;
  } catch (error) {
    // The error's name only. It can carry request details.
    console.error("[api/run-schedules] rpc threw", { name, errorName: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

async function verifiedUser(req: Request): Promise<{ id: string; token: string } | null> {
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const user = await fetchAuthUser(SUPABASE_URL as string, SUPABASE_ANON_KEY as string, match[1], req.signal);
  return user ? { id: user.id, token: match[1] } : null;
}

interface Context {
  id: string;
  /** The owner of the message. Always returned by scheduler_context once migration 20261224120000 is applied. */
  user_id?: string;
  kind: "reminder" | "follow_up";
  event_title: string;
  event_at: string | null;
  timezone: string;
  character: {
    name: string;
    traits: string[] | null;
    speaking_style: string | null;
    temperament: string | null;
    backstory: string | null;
    behavioral_rules: string[] | null;
    is_system: boolean;
  };
  user: { name?: string; gender?: string; is_minor?: boolean };
  messages: { role: "user" | "character"; content: string; attachments?: { name?: string; mime?: string }[] | null }[];
}

const EM = String.fromCharCode(0x2014);
const EN = String.fromCharCode(0x2013);
const LONG_DASH = new RegExp("[ \\t]*[" + EM + EN + "][ \\t]*", "g");

/** Same house rule as the chat: no long dashes. Also trims quotes the model sometimes adds. */
export function cleanProactiveText(raw: string): string {
  let out = raw.replace(LONG_DASH, ", ").replace(/(\S)[ \t]+-[ \t]+/g, "$1, ").replace(/,\s*,+/g, ",").trim();
  out = out.replace(/^["'“‘]+|["'”’]+$/g, "").trim();
  return out.slice(0, 700);
}

/** Last check: a message that guilt-trips or demands a reply is thrown away, never sent. */
const GUILT =
  /\b(i missed you|miss(ed)? you so much|why (haven'?t|didn'?t|aren'?t) you (replied?|respond(ed)?|answer(ed)?|talk(ing)?|writ(e|ing))|you (never|always) (reply|answer|talk)|(stop )?ignoring me|you (have|need) to (reply|respond|answer)|you owe me|answer me)\b/i;
export function passesToneGuard(text: string): boolean {
  return text.length > 0 && !GUILT.test(text);
}

function localTime(now: Date, timeZone: string): string {
  try {
    return now.toLocaleString("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return now.toISOString();
  }
}

/** Writes one message for one claimed schedule and hands it to the database. Returns what happened. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ScheduleAccess = { ok: true; access: ProviderAccess } | { ok: false; reason: "user_unknown" | "user_mismatch" | "policy_unavailable" | "provider_restricted" };

/**
 * Which providers may write this person's message. The database already skips people who are not eligible for
 * check-ins, but it does not know which language model providers a person's country or age allows, so this asks.
 *
 * Timer runs and runs started by the person take exactly this same path with exactly the same question, using the
 * country the database already stored for that person. Every doubt fails closed:
 *   - scheduler_context did not name the owner of the message: refused (user_unknown)
 *   - the person woke their own items but the message belongs to someone else: refused (user_mismatch)
 *   - the policy service did not answer or answered nonsense: refused (policy_unavailable)
 *   - the policy says no check-ins, or lists no language model provider: refused (provider_restricted)
 */
export async function providersForSchedule(ctx: Context, signedInUserId: string | null): Promise<ScheduleAccess> {
  const owner = typeof ctx.user_id === "string" && UUID.test(ctx.user_id) ? ctx.user_id.toLowerCase() : null;
  if (!owner) return { ok: false, reason: "user_unknown" };
  if (signedInUserId !== null && signedInUserId.toLowerCase() !== owner) return { ok: false, reason: "user_mismatch" };
  const policy = await checkPolicyForUser(owner, "proactive");
  if (!policy) return { ok: false, reason: "policy_unavailable" };
  if (policy.enforced && (!policy.allowed || policy.capabilities.proactive !== true)) return { ok: false, reason: "provider_restricted" };
  const access = providerAccess(policy);
  if (!access.groq && !access.gemini) return { ok: false, reason: "provider_restricted" };
  return { ok: true, access };
}

async function processOne(secret: string, id: string, runSignal: AbortSignal, knownUserId: string | null): Promise<"sent" | "held" | "failed"> {
  const fail = async (reason: string) => {
    await rpc("scheduler_fail", { p_secret: secret, p_id: id, p_error: reason });
    return "failed" as const;
  };

  const ctx = await rpc<Context | null>("scheduler_context", { p_secret: secret, p_id: id });
  if (!ctx) return fail("no_context");

  const decision = await providersForSchedule(ctx, knownUserId);
  if (!decision.ok) return fail(decision.reason);
  const access = decision.access;

  const now = new Date();
  const system = buildSystemPrompt({
    character: {
      name: ctx.character.name,
      traits: ctx.character.traits ?? [],
      speakingStyle: ctx.character.speaking_style,
      temperament: ctx.character.temperament,
      backstory: ctx.character.backstory,
      behavioralRules: ctx.character.behavioral_rules ?? [],
      isSystem: false,
    },
    user: {
      name: ctx.user.name || undefined,
      gender: ctx.user.gender === "male" || ctx.user.gender === "female" ? ctx.user.gender : undefined,
      isMinor: Boolean(ctx.user.is_minor),
    },
    now,
    timeZone: ctx.timezone,
    proactive: {
      kind: ctx.kind,
      eventTitle: ctx.event_title,
      eventAt: ctx.event_at ? localTime(new Date(ctx.event_at), ctx.timezone) : null,
      hoursSinceEvent: ctx.event_at ? Math.max(0, Math.floor((now.getTime() - Date.parse(ctx.event_at)) / 3600e3)) : null,
    },
  });

  let history: HistoryTurn[] = ctx.messages.slice(-HISTORY_MAX_MESSAGES).map((m) => ({
    role: m.role === "character" ? "assistant" : "user",
    content: m.content,
  }));
  let total = history.reduce((sum, m) => sum + m.content.length, 0);
  while (history.length > 2 && total > HISTORY_MAX_CHARS) {
    total -= history[0].content.length;
    history = history.slice(1);
  }

  const prompt = `[Private note, not from the person: it is now ${localTime(now, ctx.timezone)}. Write the message you are sending them now.]`;
  let text = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    // The run has a time limit. An item still waiting for a provider when it ends is reported as failed, never left
    // in "processing", so the database's own retry and recovery rules take over.
    if (runSignal.aborted) return fail("run_deadline");
    const result = await generateText(system, history, prompt, "light", { access, parentSignal: runSignal });
    if (!result.ok) return fail(runSignal.aborted ? "run_deadline" : `ai_${result.status}`);
    text = cleanProactiveText(result.text);
    if (passesToneGuard(text)) break;
    text = "";
  }
  if (!text) return fail("tone_guard");

  const delivered = await rpc<{ ok: boolean; error?: string }>("scheduler_deliver", { p_secret: secret, p_id: id, p_text: text });
  if (delivered?.ok) return "sent";
  if (delivered?.error === "held") return "held";
  return fail(`deliver_${delivered?.error ?? "error"}`);
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return json({ error: "not_configured" }, 503);

  const secret = process.env.SCHEDULER_SECRET ?? "";
  const header = req.headers.get("x-scheduler-secret");

  let ids: string[] | null = null; // null means "everything due" (scheduler only)
  // Known only when a person woke their own items. The database timer has no person to name.
  let knownUserId: string | null = null;
  if (header !== null) {
    if (!secret || !sameSecret(header, secret)) return json({ error: "Unauthorized" }, 401);
  } else {
    const verified = await verifiedUser(req);
    if (!verified) return json({ error: "Unauthorized" }, 401);
    const token = verified.token;
    knownUserId = verified.id;
    // A person can only wake their own due items. The list comes through row level security.
    const rows = await boundedFetchJson<{ id: string }[]>(
      `${SUPABASE_URL}/rest/v1/scheduled_messages?status=eq.pending&due_at=lte.${encodeURIComponent(new Date().toISOString())}&select=id&limit=${MAX_PER_RUN}`,
      { headers: { apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}` } },
      TIMEOUTS.db
    )
      .then((r) => (r.ok && Array.isArray(r.data) ? r.data : []))
      .catch(() => []);
    ids = rows.map((r) => r.id);
    if (ids.length === 0) return json({ processed: 0 });
  }

  if (!secret) return json({ processed: 0, configured: false });
  if (!hasProvider("groq") && !hasProvider("gemini")) return json({ error: "not_configured" }, 503);

  const claimed = await rpc<string[]>("scheduler_claim", { p_secret: secret, p_ids: ids, p_limit: MAX_PER_RUN });
  if (!claimed) return json({ error: "claim_failed" }, 502);

  // The reply carries a space straight away and every few seconds, so a run that takes longer than 25 seconds is not cut
  // off by the platform. Nothing is cancelled when the caller hangs up: the items are already claimed, and finishing
  // them (or reporting them failed) is the only way they do not sit in "processing".
  const work = (async (): Promise<Response> => {
    const run = new AbortController();
    const timer = setTimeout(() => run.abort(), TIMEOUTS.schedulerRunMs);
    try {
      const outcomes = await Promise.all(
        claimed.map((id) =>
          processOne(secret, id, run.signal, knownUserId).catch(async () => {
            // An unexpected error must not strand the item in "processing".
            await rpc("scheduler_fail", { p_secret: secret, p_id: id, p_error: "exception" });
            return "failed" as const;
          })
        )
      );
      const summary = {
        processed: claimed.length,
        sent: outcomes.filter((o) => o === "sent").length,
        held: outcomes.filter((o) => o === "held").length,
        failed: outcomes.filter((o) => o === "failed").length,
      };
      console.log("[api/run-schedules] run", summary);
      return json(summary);
    } finally {
      clearTimeout(timer);
    }
  })();
  return keepAliveResponse(work);
}
