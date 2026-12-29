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

test("the prepared migration is administrator only and changes nothing else", (t) => {
  const file = path.join(root, "supabase/migrations/20261228100000_admin_report_status.sql");
  // That migration was applied from a file that is not kept in every copy of the repo. Skip, do not fail, when it is absent.
  if (!fs.existsSync(file)) return t.skip("20261228100000_admin_report_status.sql is not in this copy of the repo");
  const sql = fs.readFileSync(file, "utf8");
  assert.ok(/if not public\.is_platform_admin\(\)/.test(sql));
  assert.ok(/revoke all on function public\.admin_set_report_status\(uuid, text\) from anon/.test(sql));
  assert.ok(/security definer/.test(sql) && /set search_path = public/.test(sql));
  const code = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.ok(!/\b(drop|delete|truncate|alter)\b/i.test(code));
  assert.ok(!/create policy|disable row level/i.test(code));
  assert.ok(!/[\u2013\u2014]/.test(sql));
});

/* ============================== Phase 2 ============================== */

const { parseSafetyStatus } = m;

const INV = {
  id: "inv-1", report_id: "rep-1", escalation_id: null, subject_user_id: "owner-1", subject_character_id: "c1",
  summary: 'Report about "Mia" (harassment). 1 other report(s) on record. Recommended step: warn.',
  facts: { report_category: "harassment", other_reports_same_character: 1, different_people_reporting_character: 2, secret_internal: "do not show", reporter_wrote_reason: false },
  observations: [{ key: "several_reporters", text: "2 different people have reported this character." }, { key: "", text: "" }],
  recommendation: { step: "warn", why: "Two or more different people have reported this character.", basis: ["different_people_reporting_character"] },
  evidence: [{ ref: "evidence[1]", role: "character", at: "2026-12-28T10:00:05Z", excerpt: "test line" }],
  updated_at: "2026-12-28T10:01:00Z",
};
const SAFE = (over) => ({
  id: "s1", user_id: "owner-1", kind: "restriction", status: "active", reason: "Chat is paused.", duration_hours: 24,
  starts_at: "2026-12-28T10:00:00Z", ends_at: "2099-01-01T00:00:00Z", created_by_kind: "synthia", source_investigation_id: "inv-1",
  decision_note: null, decided_at: null, lifted_at: null, lift_reason: null, acknowledged_at: null, created_at: "2026-12-28T10:00:00Z", ...over,
});

test("loadAll also reads investigations and safety actions, with every field mapped", async () => {
  stub({
    "/rest/v1/escalations": { body: [ESC] },
    "/rest/v1/safety_actions": { body: [SAFE({})] },
    "/rest/v1/synthia_investigations": { body: [INV] },
  });
  const data = await repo.loadAll();
  assert.equal(data.safety.length, 1);
  assert.equal(data.safety[0].kind, "restriction");
  assert.equal(data.safety[0].durationHours, 24);
  assert.equal(data.safety[0].createdByKind, "synthia");
  assert.equal(data.investigations[0].recommendation.step, "warn");
  assert.equal(data.investigations[0].observations.length, 1, "empty observations are dropped");
  assert.equal(data.investigations[0].evidence[0].ref, "evidence[1]");
  assert.equal(data.investigations[0].subjectUserId, "owner-1");
});

test("if the Phase 2 tables cannot be read, Phase 1 still loads with empty lists", async () => {
  stub({
    "/rest/v1/escalations": { body: [ESC] },
    "/rest/v1/safety_actions": { status: 404, body: { code: "42P01", message: "relation does not exist" } },
    "/rest/v1/synthia_investigations": { status: 404, body: { code: "42P01", message: "relation does not exist" } },
  });
  const data = await repo.loadAll();
  assert.equal(data.escalations.length, 1);
  assert.deepEqual(data.safety, []);
  assert.deepEqual(data.investigations, []);
});

test("loading brings pause end times up to date first, through the admin only function", async () => {
  const calls = stub({ "/rest/v1/escalations": { body: [] } });
  await repo.loadAll();
  assert.ok(calls[0].url.includes("/rpc/admin_sweep_restrictions"));
});

test("warnings, pauses, approvals and lifts all go through their database functions with the right values", async () => {
  let calls = stub({ "/rpc/admin_issue_warning": { status: 204, body: null } });
  await repo.issueWarning("owner-1", "warning", "  Please follow the rules.  ", "inv-1");
  assert.deepEqual(calls[0].body, { p_user: "owner-1", p_kind: "warning", p_reason: "Please follow the rules.", p_investigation: "inv-1" });

  calls = stub({ "/rpc/admin_apply_restriction": { status: 204, body: null } });
  await repo.applyRestriction("owner-1", "Chat is paused.", 72, null);
  assert.deepEqual(calls[0].body, { p_user: "owner-1", p_reason: "Chat is paused.", p_hours: 72, p_investigation: null });

  calls = stub({ "/rpc/admin_decide_safety_action": { status: 204, body: null } });
  await repo.decideSafetyAction("s1", "approved", "  fine  ");
  assert.deepEqual(calls[0].body, { p_id: "s1", p_decision: "approved", p_note: "fine" });
  await repo.decideSafetyAction("s1", "declined", "   ");
  assert.equal(calls[1].body.p_note, null);

  calls = stub({ "/rpc/admin_lift_restriction": { status: 204, body: null } });
  await repo.liftRestriction("s1", "");
  assert.deepEqual(calls[0].body, { p_id: "s1", p_reason: null });

  calls = stub({ "/rpc/admin_refresh_investigation": { status: 200, body: "inv-1" } });
  await repo.refreshInvestigation({ reportId: "rep-1" });
  assert.deepEqual(calls[0].body, { p_report: "rep-1", p_escalation: null });
  await repo.refreshInvestigation({ escalationId: "esc-1" });
  assert.deepEqual(calls[1].body, { p_report: null, p_escalation: "esc-1" });
});

test("changing Synthia's pause authority uses only the existing administrator function", async () => {
  const calls = stub({ "/rpc/admin_set_capability": { status: 204, body: null } });
  await repo.setRestrictionAuthority("independent");
  assert.deepEqual(calls[0].body, { p_key: "apply_temp_restriction", p_level: "independent", p_enabled: true });
});

test("database refusals become plain sentences", () => {
  const err = (message, code = "P0001") => ({ code, message });
  assert.ok(adminErrorText(err("not_allowed", "42501")).includes("not an administrator"));
  assert.ok(adminErrorText(err("already_restricted")).includes("already paused"));
  assert.ok(adminErrorText(err("duplicate_action")).includes("just sent"));
  assert.ok(adminErrorText(err("not_pending")).includes("already decided"));
  assert.ok(adminErrorText(err("not_active")).includes("no longer active"));
  assert.ok(adminErrorText(err("cannot_target_admin")).includes("Administrator accounts"));
  assert.ok(adminErrorText(err("Could not find the function public.admin_issue_warning", "PGRST202")).includes("admin_issue_warning"));
});

test("facts show only known, labelled values and never an unknown field", () => {
  const lines = text.factLines(JSON.parse(JSON.stringify({ ...INV.facts })));
  const labels = lines.map((l) => l.label);
  assert.ok(labels.includes("Report category") && labels.includes("Different people who reported it"));
  assert.ok(!JSON.stringify(lines).includes("do not show"));
  assert.equal(lines.find((l) => l.label === "Reporter wrote a reason").value, "No");
  assert.equal(lines.find((l) => l.label === "Report category").value, "Harassment");
});

test("recommendations are labelled as steps, never as done", () => {
  assert.ok(text.stepLabel("warn").toLowerCase().includes("warning"));
  assert.ok(text.stepLabel("admin_decision").includes("beyond what Synthia may do alone"));
  assert.equal(text.stepLabel("something_else"), "something else");
});

test("pause status follows the clock, not just the stored word", () => {
  const now = Date.parse("2026-12-29T12:00:00Z");
  const a = (over) => ({ ...SAFE(over), userId: "owner-1", kind: over.kind ?? "restriction", status: over.status ?? "active", endsAt: over.ends_at ?? "2099-01-01T00:00:00Z", acknowledgedAt: over.acknowledged_at ?? null });
  assert.equal(text.effectiveSafetyStatus(a({}), now), "active");
  assert.equal(text.effectiveSafetyStatus(a({ ends_at: "2026-12-29T11:00:00Z" }), now), "ended", "time is up even if not yet swept");
  assert.equal(text.effectiveSafetyStatus(a({ status: "proposed" }), now), "proposed");
  assert.equal(text.effectiveSafetyStatus(a({ status: "lifted" }), now), "lifted");
  assert.equal(text.effectiveSafetyStatus(a({ status: "expired" }), now), "ended");
  assert.equal(text.effectiveSafetyStatus(a({ status: "declined" }), now), "declined");
  assert.equal(text.effectiveSafetyStatus(a({ kind: "warning", status: "issued" }), now), "sent");
  assert.ok(text.safetyStatusLabel(a({ status: "proposed" }), now).includes("Waiting for your approval"));
  assert.equal(text.safetyStatusLabel(a({ kind: "warning", status: "issued" }), now), "Sent, not read yet");
  assert.equal(text.safetyStatusLabel(a({ kind: "warning", status: "issued", acknowledged_at: "2026-12-29T09:00:00Z" }), now), "Sent and read");
});

test("an account with a pause open or waiting cannot get a second one from this screen", () => {
  const now = Date.parse("2026-12-29T12:00:00Z");
  const row = (over) => ({ userId: "owner-1", kind: "restriction", status: "active", endsAt: "2099-01-01T00:00:00Z", ...over });
  assert.ok(text.openRestriction([row({})], "owner-1", now));
  assert.ok(text.openRestriction([row({ status: "proposed", endsAt: null })], "owner-1", now));
  assert.equal(text.openRestriction([row({ endsAt: "2026-12-29T11:00:00Z" })], "owner-1", now), null);
  assert.equal(text.openRestriction([row({ status: "lifted" })], "owner-1", now), null);
  assert.equal(text.openRestriction([row({})], "someone-else", now), null);
});

test("the audit trail says who acted: Synthia's own process or you", () => {
  assert.equal(text.actorLabel({ key: "safety_warning_issued", details: { actor: "synthia" } }), "Synthia");
  assert.equal(text.actorLabel({ key: "safety_restriction_applied", details: { actor: "0bfa53df-8f1c-4d7d-a873-264aacd072c7" } }), "You");
  assert.equal(text.actorLabel({ key: "owner_decision", details: {} }), "You");
  assert.equal(text.actionName("safety_restriction_proposed"), "Proposed pausing chat");
  const refused = text.actionDetail({ details: { why: "monthly_limit", subject_user: "abcdef12-0000" } });
  assert.ok(refused.includes("last 30 days") && refused.includes("ABCDEF12"));
});

test("the hour choices stay inside the database limit", () => {
  for (const choice of text.HOUR_CHOICES) assert.ok(choice.hours >= 1 && choice.hours <= 168);
});

test("the person's own safety status is read defensively and only counts a pause that has an end time", () => {
  assert.deepEqual(parseSafetyStatus(null), { restricted: false, restriction: null, notices: [] });
  assert.deepEqual(parseSafetyStatus("junk"), { restricted: false, restriction: null, notices: [] });
  assert.equal(parseSafetyStatus({ restricted: true, restriction: null, notices: [] }).restricted, false, "no details means no block");
  const full = parseSafetyStatus({
    restricted: true,
    restriction: { id: "s1", reason: "Chat is paused.", ends_at: "2099-01-01T00:00:00Z" },
    notices: [{ id: "n1", kind: "warning", reason: "Please stop.", created_at: "2026-12-28T10:00:00Z" }, { kind: "warning", reason: "no id" }],
  });
  assert.equal(full.restricted, true);
  assert.equal(full.restriction.endsAt, "2099-01-01T00:00:00Z");
  assert.equal(full.notices.length, 1, "a notice without an id is ignored");
  assert.equal(full.notices[0].kind, "warning");
});

test("Phase 2 app code never writes tables directly, uses no service key, and keeps no admin flag in the browser", () => {
  for (const dir of ["src/admin", "src/safety"]) {
    for (const file of fs.readdirSync(path.join(root, dir))) {
      const source = fs.readFileSync(path.join(root, dir, file), "utf8");
      assert.ok(!/service_role|SERVICE_ROLE|serviceRole/.test(source), `${dir}/${file} mentions a service key`);
      assert.ok(!/\.from\([^;]*?\.(insert|update|delete|upsert)\(/s.test(source), `${dir}/${file} writes to a table directly`);
      assert.ok(!/[\u2013\u2014]/.test(source), `${dir}/${file} has a dash`);
      assert.ok(!/localStorage|sessionStorage/.test(source), `${dir}/${file} keeps a flag in the browser`);
    }
  }
});

const PHASE2 = path.join(root, "supabase/migrations/20261229100000_admin_phase2_safety.sql");
const sqlCode = () => fs.readFileSync(PHASE2, "utf8").split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");

test("migration: every person facing admin function checks for an administrator first", () => {
  const sql = sqlCode();
  for (const name of ["admin_refresh_investigation", "admin_issue_warning", "admin_apply_restriction", "admin_decide_safety_action", "admin_lift_restriction", "admin_sweep_restrictions"]) {
    const start = sql.indexOf(`function public.${name}(`);
    assert.ok(start >= 0, `${name} exists`);
    const body = sql.slice(start, sql.indexOf("$fn$;", sql.indexOf("$fn$", start + 40)));
    assert.ok(/if not public\.is_platform_admin\(\) then raise exception 'not_allowed'/.test(body), `${name} checks for an administrator`);
  }
});

test("migration: no permanent bans, no deleting accounts or characters, nothing about age, billing or models", () => {
  const sql = sqlCode();
  assert.ok(!/delete\s+from\s+auth\./i.test(sql));
  assert.ok(!/(delete\s+from|drop\s+table|truncate)\s+public\.(characters|sessions|messages|profiles|user_age|user_jurisdiction|billing)/i.test(sql));
  assert.ok(!/(user_age|jurisdiction|billing_|provider_|usage_|policy_settings)/i.test(sql), "does not touch age, country, billing, model or usage tables");
  assert.ok(!/banned|permanent/i.test(sql.replace(/permanent bans/gi, "")));
  assert.ok(!/[\u2013\u2014]/.test(fs.readFileSync(PHASE2, "utf8")));
});

test("migration: Synthia has no function that edits her own authority", () => {
  const sql = sqlCode();
  assert.ok(!/update\s+public\.synthia_capabilities/i.test(sql));
  assert.ok(!/admin_set_capability/.test(sql));
  assert.ok(/insert into public\.synthia_capabilities/.test(sql) && /on conflict \(key\) do nothing/.test(sql), "only adds the new rows and never overwrites");
});

test("migration: limits and safeguards are enforced in the database", () => {
  const sql = sqlCode();
  assert.ok(/least\(greatest\(coalesce\(p_hours, 24\), 1\), 24\)/.test(sql), "Synthia's pause is capped at 24 hours");
  assert.ok(/interval '30 days'/.test(sql) && /monthly_limit/.test(sql));
  assert.ok(/unique index if not exists safety_actions_one_open_restriction/.test(sql), "one open pause per account");
  assert.ok(/unique index if not exists safety_actions_dedupe_uq/.test(sql), "no duplicate automatic actions");
  assert.ok(/duration_hours between 1 and 168/.test(sql), "no pause longer than 7 days, and no open ended pause");
  assert.ok(/as restrictive for insert to authenticated/.test(sql) && /on public\.messages/.test(sql), "the message rule is restrictive, so it cannot be OR-ed away");
  assert.ok(/not exists \(select 1 from public\.platform_admins/.test(sql), "administrators can never be paused");
});

test("migration: new tables are admin read only, internal helpers are closed, and every definer function pins its search path", () => {
  const sql = sqlCode();
  assert.ok(/alter table public\.safety_actions enable row level security/.test(sql));
  assert.ok(/alter table public\.synthia_investigations enable row level security/.test(sql));
  assert.ok(/revoke all on public\.safety_actions from anon, authenticated/.test(sql));
  assert.ok(!/create policy[^;]*for (insert|update|delete|all)/i.test(sql.replace(/messages[\s\S]*$/, "")), "no write policies on the new tables");
  for (const internal of ["_safety_audit", "_has_chat_restriction", "_safety_sweep", "_synthia_take_action", "_synthia_investigate", "_trg_investigate_report", "_trg_investigate_escalation"]) {
    assert.ok(new RegExp(`revoke all on function public\\.${internal}\\([^)]*\\) from public, anon, authenticated`).test(sql), `${internal} is closed`);
  }
  for (const name of ["has_active_chat_restriction", "my_safety_status", "acknowledge_safety_notice", "admin_issue_warning"]) {
    assert.ok(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon`).test(sql), `${name} is closed to signed out visitors`);
  }
  const defs = sql.split(/create or replace function /).slice(1);
  for (const def of defs) {
    const head = def.slice(0, def.indexOf("$fn$"));
    assert.ok(!/security definer/.test(head) || /set search_path = public/.test(head), `${head.split("(")[0]} pins search_path`);
  }
});

test("the reply API refuses a paused account before any provider is called", () => {
  const api = fs.readFileSync(path.join(root, "api/conversation-reply.ts"), "utf8");
  const gate = api.indexOf("requireEligible(req, user.id");
  const check = api.indexOf("isChatRestricted(user.token)");
  const provider = api.indexOf('hasProvider("groq")', gate);
  assert.ok(gate > 0 && check > gate && check < provider, "the pause check sits between the age check and the providers");
  assert.ok(/chat_restricted/.test(api));
});

test("every new safety message exists in all eight languages", () => {
  const keys = ["safety.ack", "safety.composer.paused", "safety.notice.title", "safety.reason", "safety.restricted.help", "safety.restricted.title", "safety.restricted.until", "safety.sendBlocked", "safety.warning.title"];
  for (const lang of ["en", "fr", "es", "pt", "hi", "ja", "zh", "ar"]) {
    const source = fs.readFileSync(path.join(root, `src/i18n/dictionaries/${lang}.ts`), "utf8");
    for (const key of keys) assert.ok(source.includes(`"${key}":`), `${lang} has ${key}`);
    assert.ok(source.includes("{reason}") && source.includes("{time}"), `${lang} keeps its placeholders`);
  }
});

test("Synthia is told she cannot warn or pause from a conversation, in words that follow the live capability table", () => {
  const prompt = fs.readFileSync(path.join(root, "api/_lib/prompt.ts"), "utf8");
  // The old fixed sentence is gone. The text is now built from the live capability rows by describeAuthority.
  assert.ok(!/cannot warn, restrict, pause or ban anyone from a conversation\. Warnings and short chat pauses are handled/.test(prompt));
  assert.ok(/You cannot do any of this from a conversation/.test(prompt));
  assert.ok(/You do not send them from a chat, and you cannot trigger them from one/.test(prompt));
  assert.ok(/You cannot start one from a chat/.test(prompt));
  assert.ok(!/[\u2013\u2014]/.test(prompt));
});
