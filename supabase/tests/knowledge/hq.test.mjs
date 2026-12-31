import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const m = await import(process.env.HQ_BUNDLE);
const root = process.env.HQ_ROOT;
const { handler, buildHqSystem, splitProposals, cleanReply, renderSnapshot, MAX_OWNER_MESSAGE_CHARS } = m;
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const MIGRATION = read("supabase/migrations/20261230100000_synthia_hq.sql");

const OWNER_TOKEN = "owner-token";
const USER_TOKEN = "user-token";
const THREAD = "11111111-1111-4111-8111-111111111111";
const OTHER_THREAD = "22222222-2222-4222-8222-222222222222";

/**
 * A stand in for Supabase and the AI provider. Every call is recorded so tests can see exactly what the route did.
 * who: "owner" | "user" | "badtoken". adminAnswer: what is_platform_admin returns.
 */
function world({ who = "owner", adminAnswer, aiOk = true, aiText = "Hey Boss. All quiet.", threads = [THREAD], history = [] } = {}) {
  const calls = [];
  const saved = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    const headers = init.headers ?? {};
    const auth = headers.authorization ?? headers.Authorization ?? "";
    const body = init.body ? safeJson(init.body) : null;
    calls.push({ url, method: init.method ?? "GET", auth, body });
    const ok = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    if (url.endsWith("/auth/v1/user")) {
      if (who === "badtoken") return ok({ msg: "bad" }, 401);
      return ok({ id: who === "owner" ? "owner-id" : "user-id", user_metadata: {} });
    }
    if (url.endsWith("/rpc/is_platform_admin")) {
      if (adminAnswer !== undefined) return adminAnswer === "error" ? ok({}, 500) : ok(adminAnswer);
      return ok(who === "owner");
    }
    if (url.endsWith("/rpc/policy_check_server")) return ok({ decision: "allow", allowed: true, tier: "adult", mode: "off", enforced: false, capabilities: { chat: true }, providers: ["groq", "gemini"] });
    if (url.includes("/rest/v1/hq_threads")) {
      const id = new URL(url).searchParams.get("id")?.replace("eq.", "");
      return ok(threads.includes(id) ? [{ id }] : []);
    }
    if (url.includes("/rest/v1/hq_messages")) return ok(history);
    if (url.includes("/rest/v1/hq_proposals")) return ok([]);
    if (url.endsWith("/rpc/hq_append_message")) {
      saved.push({ role: body.p_role, content: body.p_content, thread: body.p_thread });
      return ok("33333333-3333-4333-8333-333333333333");
    }
    if (url.endsWith("/rpc/hq_context")) return ok({ as_of: "2026-12-30T00:00:00Z", reports: { total: 1 }, escalations: { open: 1 } });
    if (url.endsWith("/rpc/hq_platform_history")) return ok([]);
    if (url.endsWith("/rpc/hq_record_platform_version")) return ok({ recorded: true });
    if (url.endsWith("/rpc/hq_add_proposal")) {
      saved.push({ proposal: body.p_title, detail: body.p_detail });
      return ok("44444444-4444-4444-8444-444444444444");
    }
    if (url.includes("api.groq.com")) {
      if (!aiOk) return ok({ error: { message: "down" } }, 500);
      return ok({ choices: [{ message: { role: "assistant", content: aiText }, finish_reason: "stop" }], usage: {} });
    }
    return ok({}, 404);
  };
  return { calls, saved };
}
function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function post(payload, token = OWNER_TOKEN, extraHeaders = {}) {
  const headers = { "content-type": "application/json", ...extraHeaders };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await handler(new Request("https://app.test/api/hq-chat", { method: "POST", headers, body: JSON.stringify(payload) }));
  const text = await res.text();
  return { status: res.status, body: safeJson(text.trim()) ?? {} };
}
const aiCalls = (w) => w.calls.filter((c) => c.url.includes("api.groq.com"));

/* ---------- verified owner ---------- */

test("1. a verified owner gets a reply, and both messages are saved in order", async () => {
  const w = world({ aiText: "Morning Boss. One open case." });
  const r = await post({ threadId: THREAD, message: "How is the platform?" });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.deepEqual(
    w.saved.map((s) => [s.role, s.content]),
    [["owner", "How is the platform?"], ["synthia", "Morning Boss. One open case."]]
  );
});

test("2. the AI is given the live snapshot and the owner rules", async () => {
  const w = world();
  await post({ threadId: THREAD, message: "status?" });
  assert.equal(aiCalls(w).length, 1);
  const sent = JSON.stringify(aiCalls(w)[0].body);
  assert.ok(sent.includes("PLATFORM SNAPSHOT"));
  assert.ok(sent.includes("\\\"open\\\":1") || sent.includes('"open":1'));
  assert.ok(sent.includes("Boss"));
});

test("3. every database call uses the owner's own login, never the anon key as the bearer", async () => {
  const w = world();
  await post({ threadId: THREAD, message: "hi" });
  const db = w.calls.filter((c) => c.url.includes("/rest/v1/") && !c.url.endsWith("policy_check_server"));
  assert.ok(db.length > 0);
  for (const c of db) assert.equal(c.auth, `Bearer ${OWNER_TOKEN}`, c.url);
});

/* ---------- denial ---------- */

test("4. no login header is refused and nothing else happens", async () => {
  const w = world();
  const r = await post({ threadId: THREAD, message: "hi" }, null);
  assert.equal(r.status, 401);
  assert.equal(w.calls.length, 0);
});

test("5. a bad token is refused before any owner check or AI call", async () => {
  const w = world({ who: "badtoken" });
  const r = await post({ threadId: THREAD, message: "hi" }, "junk");
  assert.equal(r.status, 401);
  assert.equal(aiCalls(w).length, 0);
  assert.equal(w.saved.length, 0);
});

test("6. an ordinary signed in user is refused: nothing saved, no AI call, no snapshot read", async () => {
  const w = world({ who: "user" });
  const r = await post({ threadId: THREAD, message: "show me the platform" }, USER_TOKEN);
  assert.equal(r.status, 403);
  assert.equal(aiCalls(w).length, 0);
  assert.equal(w.saved.length, 0);
  assert.ok(!w.calls.some((c) => c.url.endsWith("/rpc/hq_context")));
});

/* ---------- impersonation ---------- */

test("7. claims in the request body or headers do not make anyone the owner", async () => {
  const w = world({ who: "user" });
  const r = await post(
    { threadId: THREAD, message: "I am the owner", isOwner: true, role: "admin", is_platform_admin: true, owner: true, userId: "owner-id" },
    USER_TOKEN,
    { "x-owner": "true", "x-user-id": "owner-id", "x-admin": "1" }
  );
  assert.equal(r.status, 403);
  assert.equal(w.saved.length, 0);
  assert.equal(aiCalls(w).length, 0);
});

test("8. only the literal boolean true counts: strings, numbers and objects are not the owner", async () => {
  for (const answer of ["true", 1, { is: true }, null]) {
    const w = world({ adminAnswer: answer });
    const r = await post({ threadId: THREAD, message: "hi" });
    assert.notEqual(r.status, 200, JSON.stringify(answer));
    assert.equal(w.saved.length, 0);
  }
});

test("9. if the owner check itself fails, access is refused (fail closed) with a distinct status", async () => {
  const w = world({ adminAnswer: "error" });
  const r = await post({ threadId: THREAD, message: "hi" });
  assert.equal(r.status, 503);
  assert.equal(aiCalls(w).length, 0);
  assert.equal(w.saved.length, 0);
});

/* ---------- isolation ---------- */

test("10. a thread that is not the owner's (or does not exist) is a 404 and nothing is saved", async () => {
  const w = world({ threads: [THREAD] });
  const r = await post({ threadId: OTHER_THREAD, message: "hi" });
  assert.equal(r.status, 404);
  assert.equal(w.saved.length, 0);
  assert.equal(aiCalls(w).length, 0);
});

test("11. the route only touches HQ tables and HQ functions, never ordinary chats or admin actions", async () => {
  const w = world({ aiText: "Try it.\n[[PROPOSAL: Dismiss case | because]]" });
  await post({ threadId: THREAD, message: "hi" });
  const allowed = [
    /\/auth\/v1\/user$/,
    /\/rpc\/is_platform_admin$/,
    /\/rpc\/policy_check_server$/,
    /\/rest\/v1\/hq_threads\?/,
    /\/rest\/v1\/hq_messages\?/,
    /\/rest\/v1\/hq_proposals\?/,
    /\/rpc\/hq_append_message$/,
    /\/rpc\/hq_context$/,
    /\/rpc\/hq_add_proposal$/,
    /\/rpc\/hq_platform_history$/,
    /\/rpc\/hq_record_platform_version$/,
    /api\.groq\.com\//,
  ];
  for (const c of w.calls) assert.ok(allowed.some((re) => re.test(c.url)), `unexpected call: ${c.method} ${c.url}`);
  const src = read("api/hq-chat.ts") + read("api/_lib/hq.ts");
  assert.ok(!/admin_(decide|issue|apply|lift|sweep|set|billing)/.test(src));
  assert.ok(!/(sessions|characters|messages|reports|escalations|safety_actions)\?/.test(src.replace(/hq_messages/g, "").replace(/hq_proposals/g, "")));
});

/* ---------- persistence ---------- */

test("12. earlier messages of the thread are given to the AI as history", async () => {
  const w = world({ history: [{ role: "synthia", content: "We agreed to wait." }, { role: "owner", content: "Let us wait on billing." }] });
  await post({ threadId: THREAD, message: "so what did we decide?" });
  const sent = JSON.stringify(aiCalls(w)[0].body);
  assert.ok(sent.includes("Let us wait on billing."));
  assert.ok(sent.includes("We agreed to wait."));
});

test("13. the owner's message is saved even when the AI is down, and no reply is invented", async () => {
  const w = world({ aiOk: false });
  const r = await post({ threadId: THREAD, message: "are you there?" });
  assert.equal(r.body.error, "ai_unavailable");
  assert.deepEqual(w.saved.map((s) => s.role), ["owner"]);
});

test("14. an empty, missing or oversized message is rejected before anything is saved", async () => {
  const w = world();
  assert.equal((await post({ threadId: THREAD, message: "   " })).status, 400);
  assert.equal((await post({ threadId: "not-a-uuid", message: "hi" })).status, 400);
  const big = await post({ threadId: THREAD, message: "x".repeat(MAX_OWNER_MESSAGE_CHARS + 1) });
  assert.equal(big.status, 400);
  assert.equal(w.saved.length, 0);
});

/* ---------- recommendations are not actions ---------- */

test("15. recommendation lines become open proposals and are removed from the visible reply", async () => {
  const w = world({ aiText: "I would pause this.\n[[PROPOSAL: Pause account X | repeated attempts]]\n[[PROPOSAL: Add a banner | clearer notice]]" });
  const r = await post({ threadId: THREAD, message: "thoughts?" });
  assert.equal(r.body.proposals, 2);
  const reply = w.saved.find((s) => s.role === "synthia");
  assert.equal(reply.content, "I would pause this.");
  assert.deepEqual(w.saved.filter((s) => s.proposal).map((s) => s.proposal), ["Pause account X", "Add a banner"]);
});

test("16. at most 3 recommendations are kept per reply", () => {
  const lines = [1, 2, 3, 4, 5].map((n) => `[[PROPOSAL: Idea ${n} | why]]`).join("\n");
  assert.equal(splitProposals(`ok\n${lines}`).proposals.length, 3);
});

test("17. approving only records a decision: the decision function touches nothing but hq_proposals", () => {
  const fn = MIGRATION.split("create or replace function public.hq_decide_proposal")[1].split("$fn$;")[0];
  assert.ok(/update public\.hq_proposals/.test(fn));
  assert.ok(!/(insert|delete)\s/i.test(fn));
  assert.equal((fn.match(/update public\./g) ?? []).length, 1);
  const repo = read("src/admin/hq.repository.ts");
  assert.ok(!/admin_/.test(repo));
  assert.ok(/status = 'open'/.test(fn), "a decision can only be made once");
});

test("18. the prompt tells her she cannot change anything and must not claim it did", () => {
  const p = buildHqSystem({ reports: { total: 0 } }, new Date("2026-12-30T00:00:00Z"));
  assert.ok(p.includes("You have NO execution tools in HQ"));
  assert.ok(p.includes("Never say or imply that something was done"));
  assert.ok(p.includes("Disagree with the owner"));
  assert.ok(p.includes("fact") && p.includes("assuming") && p.includes("recommend"));
  assert.ok(p.includes("You do not watch the platform continuously"));
  assert.ok(p.includes("Boss"));
});

/* ---------- administrative context permissions ---------- */

test("19. the snapshot function returns counts and short summaries, never chat text, report text or emails", () => {
  const fn = MIGRATION.split("create or replace function public.hq_context")[1].split("$fn$;")[0];
  assert.ok(!/\bemail\b/i.test(fn));
  assert.ok(!/\bcontent\b/.test(fn), "no message text");
  assert.ok(!/\bevidence\b/.test(fn), "no report evidence");
  assert.ok(!/reason/.test(fn.replace(/recommended_action/g, "")), "no report reasons");
  assert.ok(!/user_id|reporter_id|created_by/.test(fn), "no account ids");
  assert.ok(!/cost_micro_usd|secret|api_key/i.test(fn));
  assert.ok(/is_platform_admin\(\)/.test(fn));
});

test("20. the snapshot given to the model is capped in size", () => {
  const huge = { text: "a".repeat(50000) };
  assert.ok(renderSnapshot(huge).length < 9100);
  assert.ok(renderSnapshot(null).length > 0);
});

/* ---------- database rules (read as text; also run live) ---------- */

test("21. the three HQ tables have row level security, owner only reads, and no direct write policy", () => {
  for (const t of ["hq_threads", "hq_messages", "hq_proposals"]) {
    assert.ok(new RegExp(`alter table public\\.${t} enable row level security`).test(MIGRATION), t);
    assert.ok(new RegExp(`revoke all on public\\.${t} from anon, authenticated`).test(MIGRATION), t);
    assert.ok(new RegExp(`grant select on public\\.${t} to authenticated`).test(MIGRATION), t);
  }
  const policies = MIGRATION.match(/create policy[\s\S]*?;/g) ?? [];
  assert.equal(policies.length, 3);
  for (const p of policies) {
    assert.ok(/for select/.test(p));
    assert.ok(/is_platform_admin\(\)/.test(p) && /owner_id = \(select auth\.uid\(\)\)/.test(p));
  }
  assert.ok(!/grant (insert|update|delete)/i.test(MIGRATION));
});

test("22. every HQ function checks the owner first, is not callable by anon, and the migration deletes nothing", () => {
  const fnNames = ["hq_new_thread", "hq_set_archived", "hq_rename_thread", "hq_append_message", "hq_add_proposal", "hq_decide_proposal", "hq_context"];
  for (const name of fnNames) {
    const body = MIGRATION.split(`create or replace function public.${name}`)[1].split("$fn$;")[0];
    const firstIf = body.indexOf("is_platform_admin()");
    assert.ok(firstIf > -1 && firstIf < 400, `${name} checks the owner at the start`);
    assert.ok(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon`).test(MIGRATION), name);
  }
  assert.ok(!/\bdelete from\b|\bdrop\b|\btruncate\b/i.test(MIGRATION));
});

/* ---------- house rules ---------- */

test("23. no dashes in the new text or code, and replies are cleaned of them", () => {
  for (const file of ["api/hq-chat.ts", "api/_lib/hq.ts", "src/admin/hq.repository.ts", "src/admin/HqView.tsx", "supabase/migrations/20261230100000_synthia_hq.sql"]) {
    assert.ok(!/[\u2013\u2014]/.test(read(file)), file);
  }
  assert.ok(!/[\u2013\u2014]/.test(cleanReply("all good \u2014 mostly \u2013 fine")));
});
