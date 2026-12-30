// Vercel Edge Function: Synthia HQ, the private administrative chat.
//
// Who can use it: only a verified platform owner. The check is is_platform_admin() asked of the database with the
// caller's own login. Nothing in the request body (a flag, a name, an id) is ever used to decide access. Any
// failure of the check means "no".
//
// What it does for one message:
//   1. verify the login and the owner check, then the same age and country gate as an ordinary chat
//   2. save the owner's message
//   3. read the platform snapshot (hq_context, counts only) and the thread history, as the owner
//   4. ask the AI providers already in use, with the snapshot in the prompt
//   5. save her reply, and any recommendations as OPEN proposals (nothing is carried out)
//
// It uses the owner's own login for every database call, never a service key, so row level security and the
// hq_* functions stay the rule. It never logs message text.
import { checkOwner } from "./_lib/owner";
import { fetchAuthUser } from "./_lib/providerCall";
import { providerAccess, requireEligible } from "./_lib/policy";
import { keepAliveResponse } from "./_lib/longform";
import { HISTORY_MAX_CHARS, HISTORY_MAX_MESSAGES } from "./_lib/models";
import { MAX_OWNER_MESSAGE_CHARS, buildHqSystem, cleanReply, splitProposals } from "./_lib/hq";
import { generateText, type HistoryTurn } from "./conversation-reply";

declare const process: { env: Record<string, string | undefined> };

export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

async function rest<T>(token: string, method: string, path: string, body?: unknown): Promise<{ ok: boolean; data: T | null }> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method,
      headers: { apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) return { ok: false, data: null };
    const text = await response.text();
    return { ok: true, data: text ? (JSON.parse(text) as T) : null };
  } catch {
    return { ok: false, data: null };
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return json({ error: "not_configured" }, 503);

  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return json({ error: "unauthorized" }, 401);
  const token = match[1];
  const user = await fetchAuthUser(SUPABASE_URL, SUPABASE_ANON_KEY, token, req.signal);
  if (!user) return json({ error: "unauthorized" }, 401);

  const owner = await checkOwner(token, { supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY });
  console.log("[api/hq-chat] owner check", { status: owner.status });
  if (owner.status === "check_failed") return json({ error: "check_failed" }, 503);
  if (!owner.isOwner) return json({ error: "forbidden" }, 403);

  let payload: { threadId?: unknown; message?: unknown };
  try {
    payload = (await req.json()) as { threadId?: unknown; message?: unknown };
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const threadId = typeof payload.threadId === "string" && UUID.test(payload.threadId) ? payload.threadId : null;
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  if (!threadId || !message) return json({ error: "bad_request" }, 400);
  if (message.length > MAX_OWNER_MESSAGE_CHARS) return json({ error: "message_too_long", max: MAX_OWNER_MESSAGE_CHARS }, 400);

  const gate = await requireEligible(req, user.id, "chat", "chat");
  if (!gate.ok) return gate.response;
  const access = providerAccess(gate.policy);

  // The thread must be this owner's. Row level security hides anyone else's, so an empty answer means "not yours".
  const thread = await rest<Array<{ id: string }>>(token, "GET", `hq_threads?id=eq.${threadId}&select=id`);
  if (!thread.ok) return json({ error: "unavailable" }, 503);
  if (!thread.data || thread.data.length === 0) return json({ error: "thread_not_found" }, 404);

  // History first (before this message is saved), newest 30, oldest first.
  const past = await rest<Array<{ role: string; content: string }>>(
    token,
    "GET",
    `hq_messages?thread_id=eq.${threadId}&select=role,content&order=created_at.desc&limit=${HISTORY_MAX_MESSAGES}`
  );
  if (!past.ok) return json({ error: "unavailable" }, 503);
  let history: HistoryTurn[] = (past.data ?? [])
    .reverse()
    .map((row) => ({ role: row.role === "synthia" ? ("assistant" as const) : ("user" as const), content: row.content }));
  let total = history.reduce((sum, turn) => sum + turn.content.length, 0);
  while (history.length > 2 && total > HISTORY_MAX_CHARS) {
    total -= history[0].content.length;
    history = history.slice(1);
  }

  // Save the owner's message before asking the AI, so it is never lost if the AI is busy.
  const saved = await rest<string>(token, "POST", "rpc/hq_append_message", { p_thread: threadId, p_role: "owner", p_content: message });
  if (!saved.ok) return json({ error: "save_failed" }, 503);

  const work = (async (): Promise<Response> => {
    const snapshot = await rest<unknown>(token, "POST", "rpc/hq_context", {});
    const system = buildHqSystem(snapshot.ok ? snapshot.data : null, new Date());
    const result = await generateText(system, history, message, "standard", { access, parentSignal: req.signal });
    if (!result.ok) {
      return json({ error: "ai_unavailable", saved: true }, 503);
    }
    const { text, proposals } = splitProposals(cleanReply(result.text));
    const reply = text || "I could not put that into words just now, Boss. Try asking again.";
    const replyId = await rest<string>(token, "POST", "rpc/hq_append_message", { p_thread: threadId, p_role: "synthia", p_content: reply });
    if (!replyId.ok) return json({ error: "save_failed", saved: true }, 503);
    const messageId = typeof replyId.data === "string" ? replyId.data : null;
    let stored = 0;
    for (const proposal of proposals) {
      const done = await rest<string>(token, "POST", "rpc/hq_add_proposal", {
        p_thread: threadId,
        p_message: messageId,
        p_title: proposal.title,
        p_detail: proposal.detail,
      });
      if (done.ok) stored += 1;
    }
    return json({ ok: true, proposals: stored });
  })();

  return keepAliveResponse(work);
}
