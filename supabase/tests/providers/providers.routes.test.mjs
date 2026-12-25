// The routes around the chain: chat handler, voice, image, memory completion and the scheduler.
// A scripted network replaces every provider and database call. No key is real and no credit is used.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const SB = "https://test.supabase.invalid";
const KEYS = { groq: "gsk_TESTKEY_MUST_NEVER_BE_LOGGED", gemini: "AIzaTESTKEY_MUST_NEVER_BE_LOGGED", cartesia: "sk_car_TESTKEY_MUST_NEVER_BE_LOGGED" };
process.env.VITE_SUPABASE_URL = SB;
process.env.VITE_SUPABASE_ANON_KEY = "anon-test";
process.env.SCHEDULER_SECRET = "scheduler-secret-test";
process.env.GROQ_API_KEY = KEYS.groq;
process.env.GEMINI_API_KEY = KEYS.gemini;
process.env.CARTESIA_API_KEY = KEYS.cartesia;
process.env.GEMINI_IMAGE_MODEL = "test-image-model"; // a made-up name: every call below is mocked
process.env.IMAGE_GENERATION_ENABLED = "true"; // the pause switch, on for these tests only. Disabled-by-default has its own tests.
process.env.WEB_SEARCH_TIMEOUT_MS = "600";
delete process.env.GROQ_MODEL;
delete process.env.GEMINI_MODEL;

const url = pathToFileURL(join(process.env.PV_BUNDLE_DIR, "all.mjs")).href;
let n = 0;
const fresh = () => import(url + "?i=" + ++n);

const realFetch = globalThis.fetch;
const realRandom = Math.random;
test.beforeEach(() => { Math.random = () => 0; });
test.afterEach(() => { globalThis.fetch = realFetch; Math.random = realRandom; mock.timers.reset(); });

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const groqOk = (text) => json({ choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }], usage: {} });
const geminiOk = (text) => json({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: {} });
const hang = (init) => new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
const tick = () => new Promise((r) => setImmediate(r));
const until = async (cond, label) => { for (let i = 0; i < 400; i += 1) { if (cond()) return; await tick(); } throw new Error("never happened: " + label); };

const SESSION = "11111111-1111-4111-8111-111111111111";
const CHARACTER = "22222222-2222-4222-8222-222222222222";
const MSG = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-000000000001";
const adult = { decision: "allow", allowed: true, tier: "adult", age_result: "adult", mode: "off", enforced: false, capabilities: { chat: true, voice: true, image: true }, providers: ["groq", "gemini", "cartesia"], missing: [] };
const enforced = (over) => ({ ...adult, mode: "enforce", enforced: true, ...over });

function capture() {
  const lines = [];
  const real = { log: console.log, warn: console.warn, error: console.error };
  const take = (...a) => lines.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  console.log = take; console.warn = take; console.error = take;
  return { lines, stop: () => { console.log = real.log; console.warn = real.warn; console.error = real.error; } };
}

/** Network with Supabase, Groq, Gemini and Cartesia scripted. Everything is recorded. */
function world(opts = {}) {
  const w = { groq: [], gemini: [], cartesia: [], rpc: [], signals: {}, calls: [], policy: opts.policy ?? adult, userText: opts.userText ?? "hello there friend", claimed: opts.claimed ?? [] };
  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    if (u.startsWith(SB)) {
      const path = u.slice(SB.length);
      if (path.startsWith("/auth/v1/user")) return json({ id: USER, user_metadata: {} });
      if (path.includes("/rpc/policy_check_server")) return json(w.policy);
      if (path.includes("/rpc/")) {
        const name = path.split("/rpc/")[1];
        const args = init.body ? JSON.parse(init.body) : {};
        w.rpc.push({ name, args });
        if (opts.rpc && opts.rpc[name]) return opts.rpc[name](args);
        return json(path.includes("is_platform_admin") ? false : []);
      }
      if (path.startsWith("/rest/v1/sessions")) return json([{ id: SESSION, user_id: USER, character_id: CHARACTER }]);
      if (path.startsWith("/rest/v1/messages")) return json([{ id: MSG, role: "user", content: w.userText, attachments: null }]);
      if (path.startsWith("/rest/v1/characters")) return json([{ name: "Mira", traits: ["warm"], speaking_style: "soft", temperament: "calm", backstory: "a baker", behavioral_rules: [], is_system: false }]);
      return json([]);
    }
    if (u.includes("api.groq.com")) { const b = JSON.parse(init.body); w.groq.push(b); w.calls.push("groq"); w.signals.groq = init.signal; return (opts.groq ?? (() => groqOk("Groq reply.")))(b, w.groq.length, init); }
    if (u.includes("generativelanguage.googleapis.com")) {
      const b = JSON.parse(init.body); w.gemini.push({ body: b, url: u }); w.calls.push("gemini"); w.signals.gemini = init.signal;
      return (opts.gemini ?? (() => geminiOk("Gemini reply.")))(b, w.gemini.length, init, u);
    }
    if (u.includes("api.cartesia.ai")) { w.cartesia.push(JSON.parse(init.body)); w.calls.push("cartesia"); w.signals.cartesia = init.signal; return (opts.cartesia ?? (() => new Response("ID3audio", { status: 200, headers: { "content-type": "audio/mpeg" } })))(init); }
    throw new Error("unexpected network call: " + u);
  };
  return w;
}

const post = (path, body, extra = {}) => new Request("https://app.test" + path, { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify(body), ...extra });
const speechReq = (extra) => post("/api/speech", { text: "Hello there", voiceId: "a0e99841-438c-4a64-b679-ae501e7d6091" }, extra);
const imageReq = (extra) => post("/api/generate-image", { prompt: "a cozy bakery at dawn" }, extra);
const chatReq = () => post("/api/conversation-reply", { sessionId: SESSION, userMessageId: MSG, timeZone: "Africa/Lagos" });

// ------------------------------------------------------------------------------------ chat handler
test("chat handler: success returns the reply and asks one provider once", async () => {
  const { chatHandler } = await fresh();
  const w = world();
  const res = await chatHandler(chatReq());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).text, "Groq reply.");
  assert.deepEqual(w.calls, ["groq"]);
});

test("chat handler: busy everywhere gives the short friendly 'busy' answer after a bounded number of calls", async () => {
  const { chatHandler } = await fresh();
  const w = world({ groq: () => json({ error: { message: "slow down" } }, 429, { "retry-after": "40" }), gemini: () => json({ error: { message: "quota" } }, 429) });
  const res = await chatHandler(chatReq());
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: "ai_busy" });
  assert.deepEqual(w.calls, ["groq", "groq", "gemini"], "two supported Groq models, then Gemini once");
});

test("chat handler: a configuration failure is internally different and shown as 'unavailable', not 'busy'", async () => {
  const { chatHandler } = await fresh();
  const w = world({ groq: () => json({ error: {} }, 401), gemini: () => json({ error: {} }, 403) });
  const res = await chatHandler(chatReq());
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "ai_unavailable" });
  assert.deepEqual(w.calls, ["groq", "gemini"]);
});

test("chat handler: a provider timeout is shown as 'busy', one call per model, nothing left running", async () => {
  const { chatHandler } = await fresh();
  // The whole chat request has 23 s. Mock timers make that instant and exact.
  mock.timers.enable({ apis: ["setTimeout"] });
  const w = world({ groq: (b, i, init) => hang(init), gemini: (b, i, init) => hang(init) });
  const run = chatHandler(chatReq());
  await until(() => w.groq.length === 1, "groq asked");
  mock.timers.tick(10_001);
  await until(() => w.calls.length >= 2, "next provider asked");
  for (let i = 0; i < 6 && w.calls.length < 3; i += 1) { mock.timers.tick(1000); await tick(); }
  mock.timers.tick(30_000); await tick();
  mock.timers.tick(30_000);
  const res = await run;
  assert.ok([429, 504].includes(res.status), String(res.status));
  assert.deepEqual(await res.json(), { error: "ai_busy" });
  assert.equal(w.signals.groq.aborted, true);
  assert.ok(w.calls.length <= 4, w.calls.join(","));
});

// 11 --------------------------------------------------------------------------------- eligibility
test("eligibility intact: a blocked person reaches no provider at all", async () => {
  const { chatHandler, speech, image } = await fresh();
  const w = world({ policy: enforced({ decision: "blocked_age", allowed: false, capabilities: { chat: false }, providers: [] }) });
  assert.equal((await chatHandler(chatReq())).status, 403);
  assert.equal((await speech(speechReq())).status, 403);
  assert.equal((await image(imageReq())).status, 403);
  assert.deepEqual(w.calls, []);
});

test("eligibility intact: Groq is never asked when the policy leaves it out, and Gemini is never asked when it leaves that out", async () => {
  const { chatHandler } = await fresh();
  const onlyGemini = world({ policy: enforced({ providers: ["gemini"] }), groq: () => groqOk("must not be asked") });
  const r1 = await chatHandler(chatReq());
  assert.equal(r1.status, 200);
  assert.deepEqual(onlyGemini.calls, ["gemini"]);

  const onlyGroq = world({ policy: enforced({ providers: ["groq"] }), groq: () => json({ error: {} }, 500), gemini: () => geminiOk("must not be asked") });
  const r2 = await chatHandler(chatReq());
  assert.notEqual(r2.status, 200);
  assert.ok(!onlyGroq.calls.includes("gemini"), "a provider the policy forbids is not a fallback");
});

test("eligibility intact: voice needs the voice capability and the Cartesia provider, image needs the image capability and Gemini", async () => {
  const { speech, image } = await fresh();
  const a = world({ policy: enforced({ providers: ["groq", "gemini"] }) });
  assert.equal((await speech(speechReq())).status, 403);
  const b = world({ policy: enforced({ capabilities: { chat: true, voice: false, image: true } }) });
  assert.equal((await speech(speechReq())).status, 403);
  const c = world({ policy: enforced({ providers: ["groq", "cartesia"] }) });
  assert.equal((await image(imageReq())).status, 403);
  assert.deepEqual([a.calls, b.calls, c.calls], [[], [], []]);
});

// 9, abandoned requests ----------------------------------------------------------------------------
test("the person closes the app during a long job: the provider request is aborted and the work stops", async () => {
  const { chatHandler } = await fresh();
  // A lookup runs inside the keep-alive wrapper. Gemini searches first, and it never answers.
  const w = world({ userText: "Is there a current BTS concert in Singapore?", gemini: (b, i, init) => hang(init), groq: (b, i, init) => hang(init) });
  const res = await chatHandler(chatReq());
  const reader = res.body.getReader();
  await reader.read();
  await until(() => w.gemini.length === 1, "the lookup started");
  await reader.cancel();
  await until(() => w.signals.gemini.aborted, "upstream aborted");
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(w.signals.gemini.aborted, true, "the upstream request was aborted when the person left");
  assert.equal(w.groq.length, 0, "no backup was started for a person who is gone");
});

// ------------------------------------------------------------------------------------ voice
test("voice: success streams the audio, one call, no repeat", async () => {
  const { speech } = await fresh();
  const w = world();
  const res = await speech(speechReq());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "audio/mpeg");
  await res.arrayBuffer();
  assert.equal(w.cartesia.length, 1);
  assert.ok(w.signals.cartesia && w.signals.cartesia.aborted === false, "a deadline signal is attached");
});

test("voice: 429 passes the provider's wait on to the app and is never repeated", async () => {
  const { speech } = await fresh();
  const w = world({ cartesia: () => json({ error: "concurrency_limited" }, 429, { "retry-after": "7" }) });
  const res = await speech(speechReq());
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: "rate_limited" });
  assert.equal(res.headers.get("retry-after"), "7");
  assert.equal(w.cartesia.length, 1);
});

test("voice: 5xx, 401 and 402 map to the same app errors as before and are not repeated", async () => {
  const { speech } = await fresh();
  for (const [status, error, out] of [[500, "provider_error", 502], [503, "provider_error", 502], [401, "provider_auth", 502], [402, "credits", 402], [400, "provider_rejected", 502]]) {
    const w = world({ cartesia: () => json({ error: "x" }, status) });
    const res = await speech(speechReq());
    assert.equal(res.status, out, String(status));
    assert.equal((await res.json()).error, error);
    assert.equal(w.cartesia.length, 1, "not repeated: " + status);
  }
});

test("voice: a timeout is reported as unreachable and not repeated", async () => {
  const { speech } = await fresh();
  const w = world({ cartesia: () => { throw new DOMException("The operation timed out.", "TimeoutError"); } });
  const cap = capture();
  let res;
  try { res = await speech(speechReq()); } finally { cap.stop(); }
  assert.equal(res.status, 504);
  assert.deepEqual(await res.json(), { error: "provider_unreachable" });
  assert.equal(w.cartesia.length, 1);
  assert.match(cap.lines.join("\n"), /timeout/);
});

// ------------------------------------------------------------------------------------ image
test("image: success returns the picture, one call", async () => {
  const { image } = await fresh();
  const w = world({ gemini: () => json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "AAAA" } }] } }] }) });
  const res = await image(imageReq());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { mime: "image/png", data: "AAAA" });
  assert.equal(w.gemini.length, 1);
  assert.match(w.gemini[0].url, /test-image-model/, "the configured model is used as it is, nothing is substituted");
});

test("image: capacity, access, bad request and blocked answers keep their three messages and are never repeated", async () => {
  const { image } = await fresh();
  for (const [status, expected] of [[429, "ai_busy"], [503, "ai_busy"], [401, "ai_unavailable"], [403, "ai_unavailable"], [404, "ai_unavailable"], [400, "image_failed"]]) {
    const w = world({ gemini: () => json({ error: { message: "SENTINEL_PROVIDER_BODY" } }, status) });
    const res = await image(imageReq());
    assert.equal((await res.json()).error, expected, String(status));
    assert.equal(w.gemini.length, 1, "an image is never requested twice: " + status);
  }
  world({ gemini: () => json({ candidates: [{ content: { parts: [{ text: "I cannot draw that." }] } }] }) });
  const blocked = await image(imageReq());
  assert.equal(blocked.status, 422);
  assert.equal((await blocked.json()).error, "image_blocked");
});

test("image: a call that never answers is aborted at the deadline and reported as busy", async () => {
  const { image } = await fresh();
  mock.timers.enable({ apis: ["setTimeout"] });
  const w = world({ gemini: (b, i, init) => hang(init) });
  const cap = capture();
  let res;
  try {
    const run = image(imageReq());
    await until(() => w.gemini.length === 1, "image call started");
    mock.timers.tick(22_001);
    res = await run;
  } finally { cap.stop(); }
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "ai_busy" });
  assert.equal(w.signals.gemini.aborted, true, "the request itself was aborted");
  assert.equal(w.gemini.length, 1);
  assert.match(cap.lines.join("\n"), /timeout/, "the log says it was a timeout, not a rate limit");
});

test("image: the person leaving aborts the call", async () => {
  const { image } = await fresh();
  const w = world({ gemini: (b, i, init) => hang(init) });
  const leave = new AbortController();
  const run = image(imageReq({ signal: leave.signal }));
  await until(() => w.gemini.length === 1, "image call started");
  leave.abort();
  const res = await run;
  assert.equal(res.status, 502);
  assert.equal(w.signals.gemini.aborted, true);
});

// ------------------------------------------------------------------------------------ memory
test("memory: asks only the supported Groq model, never the shut down Llama", async () => {
  const { memoryLib } = await fresh();
  const w = world();
  const text = await memoryLib.completeJson("system", "user");
  assert.equal(text, "Groq reply.");
  assert.deepEqual(w.groq.map((b) => b.model), ["openai/gpt-oss-20b"]);
});

test("memory: Groq 429 moves to Gemini once, after a pause; both failing returns null after at most two calls", async () => {
  const { memoryLib } = await fresh();
  const w = world({ groq: () => json({ error: {} }, 429, { "retry-after": "50" }), gemini: () => json({ error: {} }, 500) });
  const began = Date.now();
  assert.equal(await memoryLib.completeJson("system", "user"), null);
  assert.deepEqual(w.calls, ["groq", "gemini"]);
  assert.ok(Date.now() - began >= 200, "not an instant cascade");
});

test("memory: a safety refusal or a bad request is not sent anywhere else", async () => {
  const { memoryLib } = await fresh();
  const w = world({ groq: () => json({ choices: [{ message: { content: "" }, finish_reason: "content_filter" }] }) });
  assert.equal(await memoryLib.completeJson("system", "user"), null);
  assert.deepEqual(w.calls, ["groq"]);
});

test("memory: ten passes in a row during an outage do not become ten rounds of calls", async () => {
  const { memoryLib } = await fresh();
  const w = world({ groq: () => json({ error: {} }, 429, { "retry-after": "60" }), gemini: () => json({ error: {} }, 429, { "retry-after": "60" }) });
  for (let i = 0; i < 10; i += 1) assert.equal(await memoryLib.completeJson("system", "user"), null);
  assert.ok(w.calls.length <= 2, "the models that said slow down are left alone: " + w.calls.join(","));
});

test("memory: a hung provider is aborted at 20 seconds, then the backup answers", async () => {
  const { memoryLib } = await fresh();
  mock.timers.enable({ apis: ["setTimeout"] });
  const w = world({ groq: (b, i, init) => hang(init) });
  const run = memoryLib.completeJson("system", "user");
  await until(() => w.groq.length === 1, "groq asked");
  mock.timers.tick(20_001);
  const text = await run;
  assert.equal(w.signals.groq.aborted, true);
  assert.equal(text, "Gemini reply.");
});

// ------------------------------------------------------------------------------------ scheduler
const schedCtx = { id: "x", user_id: "55555555-5555-4555-8555-555555555555", kind: "reminder", event_title: "Dentist", event_at: null, timezone: "Africa/Lagos", character: { name: "Mira", traits: ["warm"], speaking_style: "soft", temperament: "calm", backstory: "a baker", behavioral_rules: [], is_system: false }, user: { name: "Ada" }, messages: [] };
const schedRpc = () => ({
  scheduler_claim: () => json(["id1", "id2", "id3"]),
  scheduler_context: () => json(schedCtx),
  scheduler_fail: () => json("retry"),
  scheduler_deliver: () => json({ ok: true }),
});
// The scheduler answers right away and keeps the connection alive while it works, so a test waits for the body.
const run = async (handler) => {
  const res = await handler(new Request("https://app.test/api/run-schedules", { method: "POST", headers: { "x-scheduler-secret": process.env.SCHEDULER_SECRET } }));
  const text = await res.text();
  return new Response(text, { status: res.status, headers: res.headers });
};
const count = (w, name) => w.rpc.filter((r) => r.name === name).length;

test("scheduler: with every provider busy each item fails once and the run ends, nothing loops", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: schedRpc(), groq: () => json({ error: {} }, 429, { "retry-after": "45" }), gemini: () => json({ error: {} }, 429, { "retry-after": "45" }) });
  const res = await run(schedules);
  assert.deepEqual(await res.json(), { processed: 3, sent: 0, held: 0, failed: 3 });
  assert.equal(count(w, "scheduler_fail"), 3, "one failure report per item, the database decides when to try again");
  assert.equal(count(w, "scheduler_deliver"), 0);
  assert.ok(w.calls.length <= 15, "bounded by 5 provider calls per item: " + w.calls.length);
  const settled = w.calls.length;
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(w.calls.length, settled, "nothing keeps retrying after the run");
  assert.ok(w.rpc.filter((r) => r.name === "scheduler_fail").every((r) => r.args.p_error === "ai_429"));
});

test("scheduler: the next run during the same outage leaves the resting models alone", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: schedRpc(), groq: () => json({ error: {} }, 429, { "retry-after": "60" }), gemini: () => json({ error: {} }, 429, { "retry-after": "60" }) });
  await run(schedules);
  const afterFirst = w.calls.length;
  await run(schedules);
  assert.equal(w.calls.length, afterFirst, "no provider call at all in the second run while both are resting");
});

test("scheduler: a working provider still sends the message", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: { ...schedRpc(), scheduler_claim: () => json(["id1"]) }, groq: () => groqOk("Hi Ada, your dentist visit is soon.") });
  const res = await run(schedules);
  assert.deepEqual(await res.json(), { processed: 1, sent: 1, held: 0, failed: 0 });
  assert.equal(count(w, "scheduler_deliver"), 1);
});

test("scheduler: a message that fails the tone check is tried twice at most, then dropped", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: { ...schedRpc(), scheduler_claim: () => json(["id1"]) }, groq: () => groqOk("Why haven't you replied to me?") });
  const res = await run(schedules);
  assert.equal((await res.json()).failed, 1);
  assert.equal(w.groq.length, 2);
  assert.equal(count(w, "scheduler_deliver"), 0);
});

test("scheduler: a wrong secret reaches no provider", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: schedRpc() });
  const res = await schedules(new Request("https://app.test/api/run-schedules", { method: "POST", headers: { "x-scheduler-secret": "wrong" } }));
  assert.equal(res.status, 401);
  assert.deepEqual(w.calls, []);
});

// 10, privacy across routes ---------------------------------------------------------------------------
test("no key, prompt text or provider error text reaches the logs from voice, image, memory or the scheduler", async () => {
  const { speech, image, memoryLib, schedules } = await fresh();
  const bad = json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz " + KEYS.groq + " " + KEYS.gemini + " " + KEYS.cartesia } }, 500);
  const cap = capture();
  try {
    world({ cartesia: () => bad.clone() });
    await speech(post("/api/speech", { text: "SENTINEL_USER_WORDS_xyz", voiceId: "a0e99841-438c-4a64-b679-ae501e7d6091" }));
    world({ gemini: () => bad.clone() });
    await image(post("/api/generate-image", { prompt: "SENTINEL_USER_WORDS_xyz" }));
    world({ groq: () => bad.clone(), gemini: () => bad.clone() });
    await memoryLib.completeJson("SENTINEL_USER_WORDS_xyz", "SENTINEL_USER_WORDS_xyz");
    world({ rpc: { ...schedRpc(), scheduler_context: () => json({ ...schedCtx, messages: [{ role: "user", content: "SENTINEL_USER_WORDS_xyz" }] }) }, groq: () => bad.clone(), gemini: () => bad.clone() });
    await run(schedules);
  } finally { cap.stop(); }
  const text = cap.lines.join("\n");
  assert.ok(cap.lines.length > 5);
  for (const needle of ["SENTINEL_USER_WORDS_xyz", "SENTINEL_PROVIDER_BODY_xyz", KEYS.groq, KEYS.gemini, KEYS.cartesia, "Bearer", process.env.SCHEDULER_SECRET]) {
    assert.ok(!text.includes(needle), "found in logs: " + needle);
  }
});
