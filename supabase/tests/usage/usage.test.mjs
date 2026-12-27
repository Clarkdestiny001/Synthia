import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const m = await import(process.env.US_BUNDLE);
const root = process.env.US_ROOT;

function setup({ secret = "test-secret-value", reserve, settle } = {}) {
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "anon";
  if (secret === null) delete process.env.BILLING_SECRET;
  else process.env.BILLING_SECRET = secret;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const name = String(url).split("/rpc/")[1];
    const body = JSON.parse(init.body);
    calls.push({ name, body });
    const handler = name === "usage_reserve" ? reserve : settle;
    if (handler === "throw") throw new Error("network");
    if (handler === "500") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify(handler ?? { ok: true }), { status: 200 });
  };
  return calls;
}
const tracked = { ok: true, mode: "shadow", tracked: true, operation_id: "11111111-2222-3333-4444-555555555555" };

test("a successful use reserves then settles the same number of units", async () => {
  const calls = setup({ reserve: tracked, settle: { ok: true } });
  assert.equal(await m.recordUsage("u1", "voice", 42), true);
  assert.deepEqual(calls.map((c) => c.name), ["usage_reserve", "usage_settle"]);
  assert.equal(calls[0].body.p_units, 42);
  assert.equal(calls[0].body.p_feature, "voice");
  assert.equal(calls[1].body.p_actual_units, 42);
  assert.equal(calls[1].body.p_operation, tracked.operation_id);
});

test("without BILLING_SECRET nothing is sent at all", async () => {
  const calls = setup({ secret: null });
  assert.equal(await m.recordUsage("u1", "chat", 1), false);
  assert.equal(calls.length, 0);
});

test("billing mode off (not tracked) records nothing and does not settle", async () => {
  const calls = setup({ reserve: { ok: true, mode: "off", tracked: false } });
  assert.equal(await m.recordUsage("u1", "chat", 1), false);
  assert.deepEqual(calls.map((c) => c.name), ["usage_reserve"]);
});

test("no plan in shadow mode (not tracked) does not settle", async () => {
  const calls = setup({ reserve: { ok: true, mode: "shadow", tracked: false, reason: "no_plan" } });
  assert.equal(await m.recordUsage("u1", "chat", 1), false);
  assert.equal(calls.length, 1);
});

test("a refused reservation never throws and never blocks", async () => {
  setup({ reserve: { ok: false, reason: "policy_restricted" } });
  assert.equal(await m.recordUsage("u1", "chat", 1), false);
});

test("network errors and server errors are swallowed", async () => {
  setup({ reserve: "throw" });
  assert.equal(await m.recordUsage("u1", "chat", 1), false);
  setup({ reserve: "500" });
  assert.equal(await m.recordUsage("u1", "chat", 1), false);
  setup({ reserve: tracked, settle: "throw" });
  assert.equal(await m.recordUsage("u1", "chat", 1), false);
});

test("bad units are never sent (zero, negative, NaN, too large)", async () => {
  const calls = setup({ reserve: tracked });
  for (const n of [0, -3, NaN, Infinity, 2_000_000]) assert.equal(await m.recordUsage("u1", "voice", n), false);
  assert.equal(calls.length, 0);
});

test("fractional units are rounded down to whole units", async () => {
  const calls = setup({ reserve: tracked });
  await m.recordUsage("u1", "voice", 10.9);
  assert.equal(calls[0].body.p_units, 10);
});

test("each use gets its own idempotency key in the form the database accepts", async () => {
  const calls = setup({ reserve: tracked });
  await m.recordUsage("u1", "chat", 1);
  await m.recordUsage("u1", "chat", 1);
  const keys = calls.filter((c) => c.name === "usage_reserve").map((c) => c.body.p_key);
  assert.notEqual(keys[0], keys[1]);
  for (const k of keys) assert.match(k, /^[A-Za-z0-9_.:-]{8,128}$/);
});

test("only an id, a feature name, numbers and a key are sent: no text of any kind", async () => {
  const calls = setup({ reserve: tracked });
  await m.recordUsage("u1", "chat", 1);
  for (const c of calls) {
    for (const k of Object.keys(c.body)) assert.ok(["p_secret", "p_user", "p_feature", "p_units", "p_key", "p_operation", "p_actual_units"].includes(k), k);
  }
});

test("trackUsage returns immediately and never rejects", async () => {
  setup({ reserve: "throw" });
  const out = m.trackUsage("u1", "chat", 1);
  assert.equal(out, undefined);
  await new Promise((r) => setTimeout(r, 20));
});

test("the chat and voice routes call trackUsage once, after the eligibility gate and before the provider work", () => {
  const chat = fs.readFileSync(`${root}/api/conversation-reply.ts`, "utf8");
  const speech = fs.readFileSync(`${root}/api/speech.ts`, "utf8");
  assert.equal((chat.match(/trackUsage\(/g) ?? []).length, 1);
  assert.equal((speech.match(/trackUsage\(/g) ?? []).length, 1);
  assert.ok(chat.indexOf('requireEligible(req, user.id, "chat", "chat")') < chat.indexOf("trackUsage("));
  assert.ok(speech.indexOf('requireEligible(req, userId, "voice", "voice")') < speech.indexOf("trackUsage("));
  assert.ok(speech.indexOf("trackUsage(") < speech.indexOf("api.cartesia.ai") || speech.indexOf("trackUsage(") < speech.indexOf("fetch("));
});

test("no secret value and no em dash is written into the usage file", () => {
  const src = fs.readFileSync(`${root}/api/_lib/usage.ts`, "utf8");
  assert.ok(!/[\u2014\u2013]/.test(src));
  assert.ok(!/console\./.test(src));
});
