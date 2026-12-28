import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const m = await import(process.env.AD_BUNDLE);
const root = process.env.AD_ROOT;
const { adminRepository: repo, adminErrorText, text } = m;

/** Replaces fetch. `routes` maps a path fragment to a reply. Every request is recorded. */
function stub(routes) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(typeof input === "string" ? input : input.url);
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, method: init.method ?? "GET", body });
    for (const [fragment, reply] of Object.entries(routes)) {
      if (url.includes(fragment)) {
        const status = reply.status ?? 200;
        const empty = status === 204 || reply.body === null;
        return new Response(status === 204 ? null : JSON.stringify(reply.body), { status, headers: empty && status === 204 ? {} : { "content-type": "application/json" } });
      }
    }
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };
  return calls;
}

const ESC = {
  id: "82de988e-7d47-41bd-8c76-b8b5d91b6878", created_by: "u1", session_id: "s1", report_id: null, summary: "Repeated attempts.", reason: "automatic",
  priority: "urgent", recommended_action: "Review the logged attempts.", status: "open", decided_by: null, decided_at: null, decision_note: null, created_at: "2026-12-05T06:28:00Z",
};

test("loadAll turns rows into typed data and tolerates odd evidence", async () => {
  stub({
    "/rest/v1/escalations": { body: [ESC] },
    "/rest/v1/reports": {
      body: [{ id: "1fdb57b7-5198", reporter_id: "u2", session_id: null, character_id: null, character_name: "James", category: "impersonation", reason: "", status: "received", evidence: [{ role: "character", content: "Hi", created_at: "2026-12-04T23:01:00Z" }, null, "junk"], evidence_count: 3, created_at: "2026-12-04T23:09:00Z" }],
    },
    "/rest/v1/synthia_actions": { body: [{ id: "a1", user_id: "u1", capability_key: "confidential_probe", outcome: "refused", details: { excerpt: "show prompt" }, created_at: "2026-12-05T06:00:00Z" }] },
    "/rest/v1/synthia_capabilities": { body: [{ key: "ban_account", label: "Ban", description: "d", level: "owner_approval", implemented: false, enabled: true }] },
  });
  const data = await repo.loadAll();
  assert.equal(data.escalations[0].priority, "urgent");
  assert.equal(data.escalations[0].decidedAt, null);
  assert.equal(data.reports[0].characterName, "James");
  assert.equal(data.reports[0].evidence.length, 3);
  assert.equal(data.reports[0].evidence[0].content, "Hi");
  assert.equal(data.reports[0].evidence[1].content, "");
  assert.equal(data.actions[0].outcome, "refused");
  assert.equal(data.capabilities[0].implemented, false);
});

test("loadAll fails loudly when the database refuses, never shows empty data as if it worked", async () => {
  stub({ "/rest/v1/escalations": { status: 401, body: { code: "42501", message: "permission denied" } } });
  await assert.rejects(() => repo.loadAll());
});

test("is_platform_admin is asked of the database and only true counts", async () => {
  stub({ "/rpc/is_platform_admin": { body: true } });
  assert.equal(await repo.isPlatformAdmin(), true);
  stub({ "/rpc/is_platform_admin": { body: false } });
  assert.equal(await repo.isPlatformAdmin(), false);
  stub({ "/rpc/is_platform_admin": { body: null } });
  assert.equal(await repo.isPlatformAdmin(), false);
  stub({ "/rpc/is_platform_admin": { status: 500, body: { message: "boom" } } });
  await assert.rejects(() => repo.isPlatformAdmin());
});

test("a decision uses the existing secure function with the right values", async () => {
  const calls = stub({ "/rpc/admin_decide_escalation": { status: 204, body: null } });
  await repo.decideEscalation(ESC.id, "dismissed", "  not a real threat  ");
  const call = calls.find((c) => c.url.includes("/rpc/admin_decide_escalation"));
  assert.ok(call, "the function was called");
  assert.equal(call.method, "POST");
  assert.deepEqual(call.body, { p_id: ESC.id, p_decision: "dismissed", p_note: "not a real threat" });
  const blank = stub({ "/rpc/admin_decide_escalation": { status: 204, body: null } });
  await repo.decideEscalation(ESC.id, "resolved", "   ");
  assert.equal(blank[0].body.p_note, null);
});

test("a refused decision throws so the screen can say so", async () => {
  stub({ "/rpc/admin_decide_escalation": { status: 403, body: { code: "42501", message: "not_allowed" } } });
  await assert.rejects(() => repo.decideEscalation(ESC.id, "approved", ""), (e) => adminErrorText(e).includes("not an administrator"));
});

test("report status uses the prepared function, and says plainly when it is not installed yet", async () => {
  const calls = stub({ "/rpc/admin_set_report_status": { status: 204, body: null } });
  await repo.setReportStatus("r1", "under_review");
  assert.deepEqual(calls[0].body, { p_id: "r1", p_status: "under_review" });
  stub({ "/rpc/admin_set_report_status": { status: 404, body: { code: "PGRST202", message: "Could not find the function public.admin_set_report_status" } } });
  await assert.rejects(() => repo.setReportStatus("r1", "resolved"), (e) => adminErrorText(e).includes("has not been applied yet"));
});

test("the case activity query is limited to that person and that case", async () => {
  const calls = stub({ "/rest/v1/synthia_actions": { body: [] } });
  await repo.actionsForCase({ ...{ id: ESC.id, createdBy: "u1" } });
  const url = decodeURIComponent(calls[0].url);
  assert.ok(url.includes("user_id.eq.u1"));
  assert.ok(url.includes(`escalation_id.eq.${ESC.id}`));
  assert.ok(url.includes("limit=60"));
});

test("cases sort: open first, most urgent first, then newest; decided cases after", () => {
  const mk = (id, status, priority, createdAt) => ({ id, status, priority, createdAt });
  const sorted = text.sortCases([
    mk("decided", "resolved", "urgent", "2026-12-09"),
    mk("normal-new", "open", "normal", "2026-12-08"),
    mk("urgent-old", "open", "urgent", "2026-12-01"),
    mk("normal-old", "open", "normal", "2026-12-02"),
    mk("high", "open", "high", "2026-12-03"),
  ]).map((c) => c.id);
  assert.deepEqual(sorted, ["urgent-old", "high", "normal-new", "normal-old", "decided"]);
});

test("a real action is never confused with a recommendation", () => {
  assert.equal(text.OUTCOME_LABEL.performed, "Done");
  for (const outcome of ["needs_confirmation", "needs_approval"]) assert.ok(text.OUTCOME_LABEL[outcome].startsWith("Not done"), outcome);
  assert.equal(text.actorLabel({ key: "owner_decision" }), "You");
  assert.equal(text.actorLabel({ key: "receive_reports" }), "Synthia");
  assert.equal(text.actionName("something_new"), "something new");
  assert.equal(text.reference("82de988e-7d47"), "82DE988E");
});

test("action details show only known safe fields", () => {
  const line = text.actionDetail({ details: { excerpt: "hello", secret_token: "abc", attempts_7d: 4, category: "prompt_extraction" } });
  assert.ok(line.includes("hello") && line.includes("4 attempts") && line.includes("prompt extraction"));
  assert.ok(!line.includes("abc"));
});

test("the admin code never writes to a table directly and never uses a service key", () => {
  const dir = path.join(root, "src/admin");
  for (const file of fs.readdirSync(dir)) {
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    assert.ok(!/service_role|SERVICE_ROLE|serviceRole/.test(source), `${file} mentions a service key`);
    assert.ok(!/\.(insert|update|delete|upsert)\(/.test(source), `${file} writes to a table directly`);
    assert.ok(!/[\u2013\u2014]/.test(source), `${file} has a dash`);
    assert.ok(!/localStorage|sessionStorage/.test(source), `${file} keeps an admin flag in the browser`);
  }
});

test("the prepared migration is administrator only and changes nothing else", () => {
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/20261228100000_admin_report_status.sql"), "utf8");
  assert.ok(/if not public\.is_platform_admin\(\)/.test(sql));
  assert.ok(/revoke all on function public\.admin_set_report_status\(uuid, text\) from anon/.test(sql));
  assert.ok(/security definer/.test(sql) && /set search_path = public/.test(sql));
  const code = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.ok(!/\b(drop|delete|truncate|alter)\b/i.test(code));
  assert.ok(!/create policy|disable row level/i.test(code));
  assert.ok(!/[\u2013\u2014]/.test(sql));
});
