import { HISTORY_MAX_CHARS, HISTORY_MAX_MESSAGES } from "./_lib/models";
import { buildSystemPrompt } from "./_lib/prompt";
import { generateText, hasProvider, type HistoryTurn } from "./conversation-reply";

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
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token ?? SUPABASE_ANON_KEY}` },
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      console.error("[api/run-schedules] rpc failed", { name, status: response.status });
      return null;
    }
    return (await response.json()) as T;
  } catch (error) {
    console.error("[api/run-schedules] rpc threw", { name }, error);
    return null;
  }
}

async function verifiedUserToken(req: Request): Promise<string | null> {
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: `Bearer ${match[1]}`, apikey: SUPABASE_ANON_KEY as string } });
    if (!response.ok) return null;
    const data = (await response.json()) as { id?: unknown };
    return typeof data.id === "string" ? match[1] : null;
  } catch {
    return null;
  }
}

interface Context {
  id: string;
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
async function processOne(secret: string, id: string): Promise<"sent" | "held" | "failed"> {
  const fail = async (reason: string) => {
    await rpc("scheduler_fail", { p_secret: secret, p_id: id, p_error: reason });
    return "failed" as const;
  };

  const ctx = await rpc<Context | null>("scheduler_context", { p_secret: secret, p_id: id });
  if (!ctx) return fail("no_context");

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
    const result = await generateText(system, history, prompt, "light");
    if (!result.ok) return fail(`ai_${result.status}`);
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
  if (header !== null) {
    if (!secret || !sameSecret(header, secret)) return json({ error: "Unauthorized" }, 401);
  } else {
    const token = await verifiedUserToken(req);
    if (!token) return json({ error: "Unauthorized" }, 401);
    // A person can only wake their own due items. The list comes through row level security.
    const rows = await fetch(
      `${SUPABASE_URL}/rest/v1/scheduled_messages?status=eq.pending&due_at=lte.${encodeURIComponent(new Date().toISOString())}&select=id&limit=${MAX_PER_RUN}`,
      { headers: { apikey: SUPABASE_ANON_KEY, authorization: `Bearer ${token}` } }
    )
      .then((r) => (r.ok ? (r.json() as Promise<{ id: string }[]>) : []))
      .catch(() => []);
    ids = rows.map((r) => r.id);
    if (ids.length === 0) return json({ processed: 0 });
  }

  if (!secret) return json({ processed: 0, configured: false });
  if (!hasProvider("groq") && !hasProvider("gemini")) return json({ error: "not_configured" }, 503);

  const claimed = await rpc<string[]>("scheduler_claim", { p_secret: secret, p_ids: ids, p_limit: MAX_PER_RUN });
  if (!claimed) return json({ error: "claim_failed" }, 502);

  const outcomes = await Promise.all(claimed.map((id) => processOne(secret, id).catch(() => "failed" as const)));
  const summary = {
    processed: claimed.length,
    sent: outcomes.filter((o) => o === "sent").length,
    held: outcomes.filter((o) => o === "held").length,
    failed: outcomes.filter((o) => o === "failed").length,
  };
  console.log("[api/run-schedules] run", summary);
  return json(summary);
}
