// Review follow-up tests: image switch, request timing, lookup handling, provider eligibility on every path,
// and the behaviours that must not change (voice id, memory notes, history). Mocked network only.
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
process.env.GEMINI_IMAGE_MODEL = "test-image-model";
process.env.WEB_SEARCH_TIMEOUT_MS = "20000";
delete process.env.IMAGE_GENERATION_ENABLED;
delete process.env.GROQ_MODEL;
delete process.env.GEMINI_MODEL;

const url = pathToFileURL(join(process.env.PV_BUNDLE_DIR, "all.mjs")).href;
let n = 0;
const fresh = () => import(url + "?r=" + ++n);

const realFetch = globalThis.fetch;
const realRandom = Math.random;
test.beforeEach(() => { Math.random = () => 0; delete process.env.IMAGE_GENERATION_ENABLED; });
test.afterEach(() => { globalThis.fetch = realFetch; Math.random = realRandom; mock.timers.reset(); delete process.env.IMAGE_GENERATION_ENABLED; });

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const groqOk = (text, extra = {}) => json({ choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }], usage: {}, ...extra });
const geminiOk = (text, grounding) => json({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP", ...(grounding ? { groundingMetadata: grounding } : {}) }], usageMetadata: {} });
const hang = (init) => new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
const tick = () => new Promise((r) => setImmediate(r));
const until = async (cond, label) => { for (let i = 0; i < 500; i += 1) { if (cond()) return; await tick(); } throw new Error("never happened: " + label); };
const hasBrowser = (b) => JSON.stringify(b.tools || []).includes("browser_search");
const searchResults = (items) => ({ executed_tools: [{ type: "search", search_results: { results: items } }] });
const grounded = () => ({ groundingChunks: [{ web: { uri: "https://example.com/a", title: "T" } }], webSearchQueries: ["q"], groundingSupports: [{ segment: { text: "x" }, groundingChunkIndices: [0] }] });

/** Moves mocked time forward in small steps, letting chained async work run, until the promise settles. */
async function settle(promise, maxMs = 120_000, step = 250) {
  let done = false;
  let value; let error;
  promise.then((v) => { done = true; value = v; }, (e) => { done = true; error = e; });
  for (let t = 0; t <= maxMs && !done; t += step) {
    await tick(); await tick();
    if (done) break;
    mock.timers.tick(step);
  }
  await tick(); await tick();
  if (!done) throw new Error("did not settle within " + maxMs + "ms of mocked time");
  if (error) throw error;
  return value;
}
const sleepMock = (ms) => new Promise((r) => setTimeout(r, ms));

const SESSION = "11111111-1111-4111-8111-111111111111";
const CHARACTER = "22222222-2222-4222-8222-222222222222";
const MSG = "33333333-3333-4333-8333-333333333333";
const OLD1 = "33333333-3333-4333-8333-000000000001";
const OLD2 = "33333333-3333-4333-8333-000000000002";
let userNo = 0;
const newUser = () => `44444444-4444-4444-8444-${String(++userNo).padStart(12, "0")}`;
const VOICE = "a0e99841-438c-4a64-b679-ae501e7d6091";
const adult = { decision: "allow", allowed: true, tier: "adult", age_result: "adult", mode: "off", enforced: false, capabilities: { chat: true, voice: true, image: true, memory: true, proactive: true }, providers: ["groq", "gemini", "cartesia"], missing: [] };
const enforced = (over) => ({ ...adult, mode: "enforce", enforced: true, ...over });

function capture() {
  const lines = [];
  const real = { log: console.log, warn: console.warn, error: console.error };
  const take = (...a) => lines.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  console.log = take; console.warn = take; console.error = take;
  return { lines, stop: () => { console.log = real.log; console.warn = real.warn; console.error = real.error; } };
}

function world(opts = {}) {
  const w = {
    groq: [], gemini: [], cartesia: [], rpc: [], policyCalls: [], calls: [], signals: {}, userId: opts.userId ?? newUser(),
    policy: opts.policy ?? adult, userText: opts.userText ?? "hello there friend", history: opts.history ?? [], memories: opts.memories ?? [], authDelayMs: opts.authDelayMs ?? 0,
  };
  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    if (u.startsWith(SB)) {
      const path = u.slice(SB.length);
      if (path.startsWith("/auth/v1/user")) {
        if (w.authDelayMs) await Promise.race([sleepMock(w.authDelayMs), hang(init)]);
        return json({ id: w.userId, user_metadata: {} });
      }
      if (path.includes("/rpc/policy_check_server")) {
        const args = JSON.parse(init.body);
        w.policyCalls.push(args);
        if (opts.policyDelayMs) await sleepMock(opts.policyDelayMs);
        return w.policy === "fail" ? json({ error: "x" }, 500) : json(typeof w.policy === "function" ? w.policy(args) : w.policy);
      }
      if (path.includes("/rpc/memory_retrieve")) return json(w.memories);
      if (path.includes("/rpc/")) {
        const name = path.split("/rpc/")[1];
        const args = init.body ? JSON.parse(init.body) : {};
        w.rpc.push({ name, args });
        if (opts.rpc && opts.rpc[name]) return opts.rpc[name](args);
        return json(path.includes("is_platform_admin") ? false : []);
      }
      if (path.startsWith("/rest/v1/sessions")) return json([{ id: SESSION, user_id: w.userId, character_id: CHARACTER }]);
      if (path.startsWith("/rest/v1/messages")) return json([...w.history, { id: MSG, role: "user", content: w.userText, attachments: null }].reverse());
      if (path.startsWith("/rest/v1/characters")) return json([{ name: "Mira", traits: ["warm"], speaking_style: "soft", temperament: "calm", backstory: "a baker", behavioral_rules: [], is_system: false }]);
      if (path.startsWith("/rest/v1/scheduled_messages")) return json((opts.dueIds ?? []).map((id) => ({ id })));
      if (path.startsWith("/rest/v1/memory_settings")) return json([{ collection_paused: false }]);
      return json([]);
    }
    if (u.includes("api.groq.com")) { const b = JSON.parse(init.body); w.groq.push(b); w.calls.push("groq"); w.signals.groq = init.signal; return (opts.groq ?? (() => groqOk("Groq reply.")))(b, w.groq.length, init); }
    if (u.includes("generativelanguage.googleapis.com")) {
      const b = JSON.parse(init.body); w.gemini.push(b); w.calls.push("gemini"); w.signals.gemini = init.signal; return (opts.gemini ?? (() => geminiOk("Gemini reply.")))(b, w.gemini.length, init, u);
    }
    if (u.includes("api.cartesia.ai")) { w.cartesia.push(JSON.parse(init.body)); w.calls.push("cartesia"); w.signals.cartesia = init.signal; return (opts.cartesia ?? (() => new Response("ID3audio", { status: 200, headers: { "content-type": "audio/mpeg" } })))(init); }
    throw new Error("unexpected network call: " + u);
  };
  return w;
}

const post = (path, body, extra = {}) => new Request("https://app.test" + path, { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify(body), ...extra });
const chatReq = (extra) => post("/api/conversation-reply", { sessionId: SESSION, userMessageId: MSG, timeZone: "Africa/Lagos" }, extra);
const speechReq = (body, extra) => post("/api/speech", body ?? { text: "Hello there", voiceId: VOICE, language: "en" }, extra);
const imageReq = (extra) => post("/api/generate-image", { prompt: "a cozy bakery at dawn" }, extra);
const systemOf = (b) => String(b.messages?.[0]?.content ?? "");

// ============================================================================ 1. image switch
test("image is OFF by default: a key and a model name are not enough", async () => {
  const { image } = await fresh();
  const w = world();
  assert.equal(process.env.IMAGE_GENERATION_ENABLED, undefined);
  const get = await image(new Request("https://app.test/api/generate-image"));
  assert.deepEqual(await get.json(), { configured: false });
  const res = await image(imageReq());
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "not_configured" });
  assert.deepEqual(w.calls, [], "no provider was called");
  assert.deepEqual(w.policyCalls, [], "not even the policy service was asked");
});

test("image switch: only the exact text true turns it on", async () => {
  const { image } = await fresh();
  world();
  for (const value of ["TRUE", "True", "1", "yes", "on", " true", "true ", "", "false"]) {
    process.env.IMAGE_GENERATION_ENABLED = value;
    assert.deepEqual(await (await image(new Request("https://app.test/api/generate-image"))).json(), { configured: false }, JSON.stringify(value));
    assert.equal((await image(imageReq())).status, 503, JSON.stringify(value));
  }
  process.env.IMAGE_GENERATION_ENABLED = "true";
  assert.deepEqual(await (await image(new Request("https://app.test/api/generate-image"))).json(), { configured: true });
});

test("image switch on, but the model name or key missing: still not configured", async () => {
  const { image } = await fresh();
  world();
  process.env.IMAGE_GENERATION_ENABLED = "true";
  const model = process.env.GEMINI_IMAGE_MODEL;
  delete process.env.GEMINI_IMAGE_MODEL;
  try {
    assert.deepEqual(await (await image(new Request("https://app.test/api/generate-image"))).json(), { configured: false });
  } finally { process.env.GEMINI_IMAGE_MODEL = model; }
});

// ============================================================================ 4. timing
test("auth: a sign-in service that never answers is cut at 4 seconds and reads as signed out", async () => {
  const { image } = await fresh();
  process.env.IMAGE_GENERATION_ENABLED = "true";
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const w = world({ authDelayMs: 600_000 });
  const res = await settle(image(imageReq()), 10_000);
  assert.equal(res.status, 401);
  assert.deepEqual(w.calls, []);
});

test("image: the provider is given what is left of the request's own 23 seconds, not a fresh 22", async () => {
  const { image } = await fresh();
  process.env.IMAGE_GENERATION_ENABLED = "true";
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const w = world({ authDelayMs: 3500, policyDelayMs: 3500, gemini: (b, i, init) => hang(init) });
  const began = Date.now();
  const res = await settle(image(imageReq()), 60_000);
  const took = Date.now() - began;
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "ai_busy" });
  assert.equal(w.signals.gemini.aborted, true);
  assert.ok(took <= 23_500, "answered inside the first-byte window: " + took);
  assert.ok(took >= 22_500, "used the time it had: " + took);
});

test("voice: the wait for the first audio is measured from the start of the request", async () => {
  const { speech } = await fresh();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const w = world({ authDelayMs: 3500, policyDelayMs: 3500, cartesia: (init) => hang(init) });
  const began = Date.now();
  const res = await settle(speech(speechReq()), 60_000);
  const took = Date.now() - began;
  assert.equal(res.status, 504);
  assert.deepEqual(await res.json(), { error: "provider_unreachable" });
  assert.equal(w.signals.cartesia.aborted, true);
  assert.ok(took <= 23_500 && took >= 22_500, "took " + took);
  assert.equal(w.cartesia.length, 1, "never repeated");
});

test("voice: audio that started in time may keep arriving past 25 seconds", async () => {
  const { speech } = await fresh();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const enc = new TextEncoder();
  world({
    cartesia: () => new Response(new ReadableStream({ async start(c) { c.enqueue(enc.encode("AA")); await sleepMock(30_000); c.enqueue(enc.encode("BB")); c.close(); } }), { status: 200, headers: { "content-type": "audio/mpeg" } }),
  });
  const res = await speech(speechReq());
  assert.equal(res.status, 200);
  const text = await settle(res.text(), 60_000);
  assert.equal(text, "AABB");
});

test("voice: a stalled stream is stopped at its own limit, and the person leaving stops it too", async () => {
  const { speech } = await fresh();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const enc = new TextEncoder();
  const w = world({
    cartesia: (init) => new Response(new ReadableStream({
      start(c) { c.enqueue(enc.encode("AA")); init.signal.addEventListener("abort", () => { try { c.error(new DOMException("Aborted", "AbortError")); } catch { /* closed */ } }); },
    }), { status: 200, headers: { "content-type": "audio/mpeg" } }),
  });
  const res = await speech(speechReq());
  const reader = res.body.getReader();
  assert.equal((await reader.read()).done, false);
  const next = reader.read().then(() => "value", () => "error");
  assert.equal(await settle(next, 70_000), "error", "stopped at the stream limit");
  assert.equal(w.signals.cartesia.aborted, true);

  const w2 = world({ cartesia: (init) => new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode("AA")); } }), { status: 200, headers: { "content-type": "audio/mpeg" } }) });
  const res2 = await speech(speechReq());
  const r2 = res2.body.getReader();
  await r2.read();
  await r2.cancel();
  assert.equal(w2.signals.cartesia.aborted, true, "leaving stops the upstream request");
});

// ============================================================================ 5. voice id and language
test("voice: the chosen voice id, language, text and model reach Cartesia unchanged", async () => {
  const { speech } = await fresh();
  const w = world();
  const res = await speech(speechReq({ text: "Hello there, friend.", voiceId: VOICE, language: "fr" }));
  assert.equal(res.status, 200);
  await res.arrayBuffer();
  assert.equal(w.cartesia.length, 1);
  assert.deepEqual(w.cartesia[0].voice, { id: VOICE });
  assert.equal(w.cartesia[0].transcript, "Hello there, friend.");
  assert.equal(w.cartesia[0].language, "fr");
  assert.ok(w.cartesia[0].model_id, "a model is named");
});

test("voice: a different voice id is not swapped for a default", async () => {
  const { speech } = await fresh();
  const other = "b1b1b1b1-1111-4111-8111-b1b1b1b1b1b1";
  const w = world();
  await (await speech(speechReq({ text: "Hi", voiceId: other }))).arrayBuffer();
  assert.deepEqual(w.cartesia[0].voice, { id: other });
});

// ============================================================================ 2. lookups
const LIVE = "[[LIVE_LOOKUP]]";
const lookupWorld = (extra = {}) => world({
  groq: (b) => (hasBrowser(b) ? groqOk("From the web.", searchResults([{ title: "T", url: "https://example.com/a" }])) : groqOk(LIVE)),
  gemini: (b) => (b.tools ? geminiOk("Searched answer.", grounded()) : geminiOk(LIVE)),
  ...extra,
});

test("character-asked lookup, first answer fast: it runs, succeeds, and the reply keeps the plain JSON format", async () => {
  const { chatHandler } = await fresh();
  const w = lookupWorld();
  const res = await chatHandler(chatReq());
  const raw = await res.text();
  assert.ok(raw.startsWith("{"), "no keep-alive padding for an ordinary reply");
  assert.equal(res.status, 200);
  const data = JSON.parse(raw);
  assert.equal(data.text.includes("Searched answer."), true, JSON.stringify(data));
  assert.equal(data.webSearch?.searched, true);
  assert.equal(w.gemini.filter((b) => b.tools).length, 1, "one search call, by the provider that browses first");
});

test("character-asked lookup, first answer late: no second pass is started and no provider is asked again", async () => {
  const { chatHandler } = await fresh();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const w = lookupWorld({ groq: async (b) => { if (!hasBrowser(b)) await sleepMock(18_000); return hasBrowser(b) ? groqOk("From the web.", searchResults([{ title: "T", url: "https://example.com/a" }])) : groqOk(LIVE); } });
  const began = Date.now();
  const res = await settle(chatHandler(chatReq()), 40_000);
  const raw = await res.text();
  assert.ok(raw.startsWith("{"));
  const data = JSON.parse(raw);
  assert.equal(res.status, 200);
  assert.equal(data.webSearch?.searched, false, "reported as not done, never answered from memory");
  assert.ok(!data.text.includes("LIVE_LOOKUP"));
  assert.equal(w.groq.length, 1, "only the first answer was ever requested");
  assert.equal(w.gemini.length, 0);
  assert.ok(Date.now() - began <= 23_500, "answered inside the window");
});

test("character-asked lookup, some time left: the lookup is limited to that time and a hung provider is aborted by the deadline", async () => {
  const { chatHandler } = await fresh();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const w = lookupWorld({
    groq: async (b, i, init) => { if (hasBrowser(b)) return hang(init); await sleepMock(9_000); return groqOk(LIVE); },
    gemini: (b, i, init) => hang(init),
  });
  const began = Date.now();
  const res = await settle(chatHandler(chatReq()), 60_000);
  const data = JSON.parse(await res.text());
  const took = Date.now() - began;
  assert.equal(data.webSearch?.searched, false);
  assert.ok(took <= 23_500, "never past the first-byte window: " + took);
  assert.equal(w.signals.groq.aborted, true, "the hung request was really aborted");
  assert.equal(w.signals.gemini?.aborted ?? true, true);
});

test("character-asked lookup, failed with time left: one failure sentence, written by a permitted provider, then done", async () => {
  const { chatHandler } = await fresh();
  const w = lookupWorld({
    policy: enforced({ providers: ["groq"] }),
    groq: (b) => (hasBrowser(b) ? json({ error: {} }, 500) : String(b.messages?.[0]?.content).includes("lookup did not work") ? groqOk("Ugh, my lookup flopped. Ask me again?") : groqOk(LIVE)),
    gemini: () => geminiOk("must never be asked"),
  });
  const res = await chatHandler(chatReq());
  const data = JSON.parse(await res.text());
  assert.equal(data.webSearch?.searched, false);
  assert.ok(data.text.startsWith("Ugh, my lookup flopped."));
  assert.equal(w.gemini.length, 0, "Gemini is not permitted for this person, so it is never a backup");
});

test("lookup cancellation: the person leaves during a second pass and nothing more is asked", async () => {
  const { chatHandler } = await fresh();
  const leave = new AbortController();
  const w = lookupWorld({ groq: (b, i, init) => (hasBrowser(b) ? hang(init) : groqOk(LIVE)), gemini: (b, i, init) => (b.tools ? hang(init) : geminiOk(LIVE)) });
  const run = chatHandler(chatReq({ signal: leave.signal }));
  await until(() => w.gemini.some((b) => b.tools), "second pass started");
  const callsAtLeave = w.calls.length;
  leave.abort();
  await run.catch(() => undefined);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(w.calls.length, callsAtLeave, "no provider call started after the person left");
  assert.equal(w.signals.gemini.aborted, true, "the search request itself was aborted");
});

test("planned lookup (kept alive): leaving cancels the work and no failure sentence is requested afterwards", async () => {
  const { chatHandler } = await fresh();
  const w = world({ userText: "Is there a current BTS concert in Singapore?", gemini: (b, i, init) => hang(init), groq: (b, i, init) => hang(init) });
  const res = await chatHandler(chatReq());
  const reader = res.body.getReader();
  await reader.read();
  await until(() => w.calls.length >= 1, "lookup started");
  await reader.cancel();
  await until(() => w.calls.every((_, i) => true) && (w.signals.gemini?.aborted || w.signals.groq?.aborted), "aborted");
  const settled = w.calls.length;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(w.calls.length, settled, "nothing new was requested after cancellation");
});

test("planned lookup, kept alive: a failed lookup still returns the usual padded JSON the app already reads", async () => {
  const { chatHandler } = await fresh();
  world({ userText: "Is there a current BTS concert in Singapore?", groq: () => json({ error: {} }, 500), gemini: () => json({ error: {} }, 500) });
  const res = await chatHandler(chatReq());
  const raw = await res.text();
  const data = JSON.parse(raw);
  assert.equal(data.webSearch?.searched, false);
  assert.ok(typeof data.text === "string" && data.text.length > 10);
});

// ============================================================================ 3. eligibility
test("memory model: a provider the policy leaves out is never asked, even as a backup", async () => {
  const { memoryLib } = await fresh();
  const onlyGemini = world({ groq: () => groqOk("must not be asked"), gemini: () => json({ error: {} }, 500) });
  assert.equal(await memoryLib.completeJson("s", "u", undefined, { groq: false, gemini: true }), null);
  assert.ok(onlyGemini.calls.length >= 1 && onlyGemini.calls.every((c) => c === "gemini"), onlyGemini.calls.join(","));

  const onlyGroq = world({ groq: () => json({ error: {} }, 500), gemini: () => geminiOk("must not be asked") });
  assert.equal(await memoryLib.completeJson("s", "u", undefined, { groq: true, gemini: false }), null);
  assert.ok(onlyGroq.calls.every((c) => c === "groq"), onlyGroq.calls.join(","));

  const none = world();
  assert.equal(await memoryLib.completeJson("s", "u", undefined, { groq: false, gemini: false }), null);
  assert.deepEqual(none.calls, []);
});

const memReq = (body) => post("/api/memory", body);
test("memory route: an enforced policy that lists only Gemini keeps Groq out of import parsing", async () => {
  const { memoryRoute } = await fresh();
  const w = world({ policy: enforced({ providers: ["gemini"] }), groq: () => groqOk("must not be asked"), gemini: () => geminiOk(JSON.stringify({ candidates: [{ content: "Likes tea", kind: "fact" }] })) });
  const res = await memoryRoute(memReq({ action: "parse-import", text: "I like tea and walks" }));
  assert.equal(res.status, 200);
  assert.ok(w.calls.length >= 1 && w.calls.every((c) => c === "gemini"), w.calls.join(","));
});

test("memory route: with no permitted provider, import parsing falls back to plain lines and learning is refused", async () => {
  const { memoryRoute } = await fresh();
  const w = world({ policy: enforced({ providers: ["cartesia"] }) });
  const parsed = await memoryRoute(memReq({ action: "parse-import", text: "I like tea\nI have a cat" }));
  assert.equal(parsed.status, 200);
  assert.equal((await parsed.json()).method, "lines");
  const learn = await memoryRoute(memReq({ action: "learn", sessionId: SESSION }));
  assert.equal(learn.status, 403);
  assert.equal((await learn.json()).decision, "provider_restricted");
  assert.deepEqual(w.calls, []);
  assert.deepEqual(w.rpc.filter((r) => /claim|learn/.test(r.name)), [], "nothing was claimed for a person who cannot be served");
});

test("memory route: a blocked person is refused before any provider or claim", async () => {
  const { memoryRoute } = await fresh();
  const w = world({ policy: enforced({ decision: "blocked_age", allowed: false, capabilities: { memory: false }, providers: [] }) });
  assert.equal((await memoryRoute(memReq({ action: "parse-import", text: "I like tea" }))).status, 403);
  assert.deepEqual(w.calls, []);
});

test("generateText (failure sentences, check-ins): only permitted providers, never a backup that is not permitted", async () => {
  const { chat } = await fresh();
  const w1 = world({ groq: () => groqOk("must not be asked"), gemini: () => json({ error: {} }, 500) });
  const r1 = await chat.generateText("sys", [], "hi", "light", { access: { groq: false, gemini: true } });
  assert.equal(r1.ok, false);
  assert.ok(w1.calls.every((c) => c === "gemini"));
  const w2 = world({ groq: () => json({ error: {} }, 500), gemini: () => geminiOk("must not be asked") });
  await chat.generateText("sys", [], "hi", "light", { access: { groq: true, gemini: false } });
  assert.ok(w2.calls.every((c) => c === "groq"));
  const w3 = world();
  const r3 = await chat.generateText("sys", [], "hi", "light", { access: { groq: false, gemini: false } });
  assert.deepEqual(r3, { ok: false, status: 403 });
  assert.deepEqual(w3.calls, []);
});

test("chat fallback: a lookup failure sentence never uses a provider the policy leaves out", async () => {
  const { chatHandler } = await fresh();
  const w = world({ policy: enforced({ providers: ["gemini"] }), userText: "Is there a current BTS concert in Singapore?", groq: () => groqOk("must not be asked"), gemini: () => json({ error: {} }, 500) });
  const res = await chatHandler(chatReq());
  await res.text();
  assert.equal(w.groq.length, 0);
});

// ---- scheduler
const PERSON = "55555555-5555-4555-8555-555555555555";
const schedCtx = (over = {}) => ({ id: "x", user_id: PERSON, kind: "reminder", event_title: "Dentist", event_at: null, timezone: "Africa/Lagos", character: { name: "Mira", traits: ["warm"], speaking_style: "soft", temperament: "calm", backstory: "a baker", behavioral_rules: [], is_system: false }, user: { name: "Ada" }, messages: [], ...over });
const schedRpc = (ctx, claim = ["id1"]) => ({ scheduler_claim: () => json(claim), scheduler_context: () => json(ctx), scheduler_fail: () => json("retry"), scheduler_deliver: () => json({ ok: true }) });
const runSched = async (handler, headers) => {
  const res = await handler(new Request("https://app.test/api/run-schedules", { method: "POST", headers: headers ?? { "x-scheduler-secret": process.env.SCHEDULER_SECRET } }));
  const text = await res.text();
  return { status: res.status, data: JSON.parse(text) };
};
const failures = (w) => w.rpc.filter((r) => r.name === "scheduler_fail").map((r) => r.args.p_error);

test("scheduler: the person's policy is asked with their id and only permitted providers write the message", async () => {
  const { schedules } = await fresh();
  const w = world({ policy: enforced({ providers: ["gemini"] }), rpc: schedRpc(schedCtx({ user_id: PERSON })), groq: () => groqOk("must not be asked"), gemini: () => geminiOk("Hi Ada, your dentist visit is soon.") });
  const { data } = await runSched(schedules);
  assert.deepEqual(data, { processed: 1, sent: 1, held: 0, failed: 0 });
  assert.equal(w.policyCalls.length, 1);
  assert.equal(w.policyCalls[0].p_user, PERSON);
  assert.equal(w.policyCalls[0].p_context, "proactive");
  assert.equal(w.groq.length, 0);
});

test("scheduler: restricted, not allowed, or policy unreachable means no provider is called and the item is reported failed", async () => {
  const { schedules } = await fresh();
  for (const [policy, reason] of [
    [enforced({ providers: [] }), "provider_restricted"],
    [enforced({ providers: ["cartesia"] }), "provider_restricted"],
    [enforced({ allowed: false, decision: "blocked_age" }), "provider_restricted"],
    [enforced({ capabilities: { chat: true, proactive: false } }), "provider_restricted"],
    ["fail", "policy_unavailable"],
  ]) {
    const w = world({ policy, rpc: schedRpc(schedCtx({ user_id: PERSON })) });
    const { data } = await runSched(schedules);
    assert.equal(data.failed, 1, reason);
    assert.deepEqual(failures(w), [reason]);
    assert.deepEqual(w.calls, [], "no provider was called for " + reason);
    assert.equal(w.rpc.filter((r) => r.name === "scheduler_deliver").length, 0);
  }
});

test("scheduler: a context that does not name its owner is refused, for adults and minors alike, and nothing is called", async () => {
  const { schedules } = await fresh();
  for (const owner of [undefined, null, "", "not-a-uuid", 42, "55555555-5555-4555-8555-55555555555"]) {
    for (const user of [{ name: "Ada" }, { name: "Kid", is_minor: true }]) {
      const ctx = schedCtx({ user });
      if (owner === undefined) delete ctx.user_id; else ctx.user_id = owner;
      const w = world({ rpc: schedRpc(ctx) });
      const { data } = await runSched(schedules);
      assert.equal(data.failed, 1, JSON.stringify(owner));
      assert.deepEqual(failures(w), ["user_unknown"], JSON.stringify(owner));
      assert.deepEqual(w.calls, [], "no provider");
      assert.deepEqual(w.policyCalls, [], "no policy question can be asked about nobody");
      assert.equal(w.rpc.filter((r) => r.name === "scheduler_deliver").length, 0);
    }
  }
});

test("scheduler: an answer from the policy service that is not a real decision is treated as 'could not decide'", async () => {
  const { schedules } = await fresh();
  for (const policy of [{}, { allowed: true }, { decision: "allow" }, [], "garbage"]) {
    const w = world({ policy, rpc: schedRpc(schedCtx()) });
    const { data } = await runSched(schedules);
    assert.equal(data.failed, 1, JSON.stringify(policy));
    assert.deepEqual(failures(w), ["policy_unavailable"], JSON.stringify(policy));
    assert.deepEqual(w.calls, []);
  }
});

test("scheduler: the timer path and the person's own path ask the identical question and reach the identical decision", async () => {
  const { schedules } = await fresh();
  const outcomes = [];
  for (const headers of [undefined, { authorization: "Bearer tok" }]) {
    for (const policy of [enforced({ providers: ["gemini"] }), enforced({ providers: [] }), enforced({ allowed: false, decision: "blocked_age" }), adult]) {
      const w = world({ userId: PERSON, dueIds: ["id1"], policy, rpc: schedRpc(schedCtx()), groq: () => groqOk("Hi Ada, your dentist visit is soon."), gemini: () => geminiOk("Hi Ada, your dentist visit is soon.") });
      const { data } = await runSched(schedules, headers);
      outcomes.push({ via: headers ? "person" : "timer", policy: JSON.stringify(policy.providers) + policy.allowed, question: w.policyCalls.map((c) => [c.p_user, c.p_context, c.p_detected]), result: data, groq: w.groq.length, gemini: w.gemini.length, failures: failures(w) });
    }
  }
  const half = outcomes.length / 2;
  for (let i = 0; i < half; i += 1) {
    const { via: v1, ...timer } = outcomes[i];
    const { via: v2, ...person } = outcomes[i + half];
    assert.deepEqual(person, timer, "policy case " + i);
    assert.deepEqual(timer.question, [[PERSON, "proactive", null]], "the same single question");
  }
  assert.equal(outcomes[0].groq, 0, "restricted provider unused on both paths");
});

test("scheduler: a person waking their own items cannot cause a message of someone else to be written", async () => {
  const { schedules } = await fresh();
  const OTHER = "66666666-6666-4666-8666-666666666666";
  const w = world({ userId: PERSON, dueIds: ["id1"], rpc: schedRpc(schedCtx({ user_id: OTHER })) });
  const { data } = await runSched(schedules, { authorization: "Bearer tok" });
  assert.equal(data.failed, 1);
  assert.deepEqual(failures(w), ["user_mismatch"]);
  assert.deepEqual(w.calls, []);
  assert.deepEqual(w.policyCalls, [], "refused before any policy question");
});

test("scheduler: when the database refuses a context (owner, session or character does not match), nothing is called and the item is reported failed", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: schedRpc(null) });
  const { data } = await runSched(schedules);
  assert.equal(data.failed, 1);
  assert.deepEqual(failures(w), ["no_context"]);
  assert.deepEqual(w.calls, [], "no provider");
  assert.deepEqual(w.policyCalls, [], "no policy question without an owner");
  assert.equal(w.rpc.filter((r) => r.name === "scheduler_deliver").length, 0);
});

test("scheduler: two items in one timer run are each checked for their own owner and use only that owner's permitted providers", async () => {
  const { schedules } = await fresh();
  const OTHER = "66666666-6666-4666-8666-666666666666";
  const ctxs = { id1: schedCtx({ user_id: PERSON }), id2: schedCtx({ user_id: OTHER }) };
  const policies = { [PERSON]: enforced({ providers: ["gemini"] }), [OTHER]: enforced({ providers: [] }) };
  const rpc = {
    scheduler_claim: () => json(["id1", "id2"]),
    scheduler_context: (args) => json(ctxs[args.p_id]),
    scheduler_fail: () => json("retry"),
    scheduler_deliver: () => json({ ok: true }),
  };
  const w = world({ policy: (args) => policies[args.p_user], rpc, groq: () => groqOk("must not be asked"), gemini: () => geminiOk("Hi Ada, your dentist visit is soon.") });
  const { data } = await runSched(schedules);
  assert.deepEqual(data, { processed: 2, sent: 1, held: 0, failed: 1 });
  assert.deepEqual(w.policyCalls.map((c) => c.p_user).sort(), [OTHER, PERSON].sort());
  assert.equal(w.groq.length, 0);
  assert.equal(w.gemini.length, 1, "only the permitted owner's message reached a provider");
  assert.deepEqual(failures(w), ["provider_restricted"]);
});

test("scheduler: the owner id is compared without caring about letter case", async () => {
  const { schedules } = await fresh();
  const w = world({ userId: PERSON, dueIds: ["id1"], rpc: schedRpc(schedCtx({ user_id: PERSON.toUpperCase() })), groq: () => groqOk("Hi Ada, your dentist visit is soon.") });
  const { data } = await runSched(schedules, { authorization: "Bearer tok" });
  assert.equal(data.sent, 1);
  assert.equal(w.policyCalls[0].p_user, PERSON);
});

test("scheduler: the run answers at once, keeps the connection alive, and still reports the real summary", async () => {
  const { schedules } = await fresh();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  world({ rpc: schedRpc(schedCtx(), ["a", "b"]), groq: async () => { await sleepMock(40_000); return groqOk("Hi Ada, your dentist visit is soon."); } });
  const asked = schedules(new Request("https://app.test/api/run-schedules", { method: "POST", headers: { "x-scheduler-secret": process.env.SCHEDULER_SECRET } }));
  // The work takes 40 seconds of mocked time. The response must exist within one second of it.
  const res = await settle(asked, 1000, 250);
  assert.equal(res.status, 200);
  const body = await settle(res.text(), 130_000, 500);
  assert.equal(body.startsWith(" ") || body.startsWith("{"), true);
  assert.deepEqual(JSON.parse(body), { processed: 2, sent: 2, held: 0, failed: 0 });
});

test("scheduler: an item still waiting when the run's time limit hits is reported failed, never left claimed", async () => {
  const { schedules } = await fresh();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const w = world({ rpc: schedRpc(schedCtx(), ["a", "b"]), groq: (b, i, init) => hang(init), gemini: (b, i, init) => hang(init) });
  const res = await schedules(new Request("https://app.test/api/run-schedules", { method: "POST", headers: { "x-scheduler-secret": process.env.SCHEDULER_SECRET } }));
  const body = JSON.parse(await settle(res.text(), 200_000, 500));
  assert.equal(body.processed, 2);
  assert.equal(body.failed, 2);
  assert.equal(failures(w).length, 2, "each item got exactly one failure report");
  assert.equal(w.rpc.filter((r) => r.name === "scheduler_deliver").length, 0);
});

test("scheduler: an unexpected error in one item reports it failed instead of stranding it", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: { ...schedRpc(schedCtx(), ["a", "b"]), scheduler_context: (args) => { if (args.p_id === "a") throw new Error("boom"); return json(schedCtx()); } }, groq: () => groqOk("Hi Ada, your dentist visit is soon.") });
  const { data } = await runSched(schedules);
  assert.equal(data.processed, 2);
  assert.equal(data.sent, 1);
  assert.equal(data.failed, 1);
  assert.ok(failures(w).length >= 1);
});

test("scheduler: a wrong secret still gets a plain 401 and reaches nothing", async () => {
  const { schedules } = await fresh();
  const w = world({ rpc: schedRpc(schedCtx()) });
  const res = await schedules(new Request("https://app.test/api/run-schedules", { method: "POST", headers: { "x-scheduler-secret": "wrong" } }));
  assert.equal(res.status, 401);
  assert.deepEqual(w.calls, []);
  assert.deepEqual(w.policyCalls, []);
});

// ============================================================================ 5. behaviours that must not change
test("memory notes reach the model in the system prompt", async () => {
  const { chatHandler } = await fresh();
  const w = world({ memories: [{ id: "m1", content: "Ada is allergic to peanuts", kind: "fact", importance: 3, last_confirmed_at: new Date().toISOString(), expires_at: null, is_shared: false, matched: true }] });
  const res = await chatHandler(chatReq());
  assert.equal(res.status, 200);
  assert.match(systemOf(w.groq[0]), /allergic to peanuts/);
});

test("conversation history continues: earlier turns reach the model in order, then the new message", async () => {
  const { chatHandler } = await fresh();
  const w = world({
    userText: "and what about tomorrow?",
    history: [
      { id: OLD1, role: "user", content: "What time is my dentist visit?", attachments: null },
      { id: OLD2, role: "character", content: "It is at three, I wrote it down.", attachments: null },
    ],
  });
  const res = await chatHandler(chatReq());
  assert.equal(res.status, 200);
  const turns = w.groq[0].messages.slice(1).map((m) => [m.role, m.content]);
  assert.deepEqual(turns, [["user", "What time is my dentist visit?"], ["assistant", "It is at three, I wrote it down."], ["user", "and what about tomorrow?"]]);
});

test("history and memory also reach the Gemini backup when Groq is down", async () => {
  const { chatHandler } = await fresh();
  const w = world({
    userText: "and tomorrow?",
    history: [{ id: OLD1, role: "user", content: "What time is my dentist visit?", attachments: null }],
    memories: [{ id: "m1", content: "Ada is allergic to peanuts", kind: "fact", importance: 3, last_confirmed_at: new Date().toISOString(), expires_at: null, is_shared: false, matched: true }],
    groq: () => json({ error: {} }, 500),
  });
  const res = await chatHandler(chatReq());
  assert.equal(res.status, 200);
  const g = w.gemini[0];
  assert.match(JSON.stringify(g.systemInstruction ?? g.system_instruction ?? {}), /allergic to peanuts/);
  const sent = JSON.stringify(g.contents);
  assert.ok(sent.includes("What time is my dentist visit?") && sent.includes("and tomorrow?"));
});

test("no key, token, secret or private text is logged by any of the new paths", async () => {
  const { chatHandler, speech, image, schedules, memoryRoute } = await fresh();
  process.env.IMAGE_GENERATION_ENABLED = "true";
  const bad = () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz " + KEYS.groq + " " + KEYS.gemini + " " + KEYS.cartesia } }, 500);
  const cap = capture();
  try {
    world({ userText: "SENTINEL_USER_WORDS_xyz", groq: bad, gemini: bad });
    await (await chatHandler(chatReq())).text();
    world({ userText: "SENTINEL_USER_WORDS_xyz Is there a current BTS concert in Singapore?", groq: bad, gemini: bad });
    await (await chatHandler(chatReq())).text();
    world({ cartesia: bad });
    await speech(speechReq({ text: "SENTINEL_USER_WORDS_xyz", voiceId: VOICE }));
    world({ gemini: bad });
    await image(post("/api/generate-image", { prompt: "SENTINEL_USER_WORDS_xyz" }));
    world({ groq: bad, gemini: bad });
    await memoryRoute(memReq({ action: "parse-import", text: "SENTINEL_USER_WORDS_xyz" }));
    world({ rpc: schedRpc(schedCtx({ user_id: PERSON, messages: [{ role: "user", content: "SENTINEL_USER_WORDS_xyz" }] })), groq: bad, gemini: bad });
    await runSched(schedules);
  } finally { cap.stop(); }
  const text = cap.lines.join("\n");
  assert.ok(cap.lines.length > 5);
  for (const needle of ["SENTINEL_USER_WORDS_xyz", "SENTINEL_PROVIDER_BODY_xyz", KEYS.groq, KEYS.gemini, KEYS.cartesia, "Bearer", process.env.SCHEDULER_SECRET]) {
    assert.ok(!text.includes(needle), "found in logs: " + needle);
  }
});

// ============================================================================ reminder intent and memory handoff
const NOW_MS = Date.parse("2026-12-26T12:00:00Z"); // 13:00 in Lagos
const BTS_NOTE = { id: "m9", content: "User wants a reminder to check BTS concert schedule in Singapore.", kind: "upcoming", importance: 3, last_confirmed_at: "2026-12-20T10:00:00Z", expires_at: null, is_shared: false, matched: true };
const PEANUT_NOTE = { id: "m1", content: "Ada is allergic to peanuts", kind: "fact", importance: 3, last_confirmed_at: "2026-12-20T10:00:00Z", expires_at: null, is_shared: false, matched: true };
const toolCall = (args) => json({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "propose_schedule", arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }] });
const proposed = (w) => w.rpc.filter((r) => r.name === "proactive_propose").map((r) => r.args);
const draftOk = (args) => json({ ok: true, due_local: args.p_due_local, title: args.p_title });
const workChat = [
  { id: OLD1, role: "user", content: "In five minutes time remind me to check on work", attachments: null },
  { id: OLD2, role: "character", content: "Sure, I can set that up for you.", attachments: null },
];

async function reminderTurn({ history, userText, memories, args }) {
  const { chatHandler } = await fresh();
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  const w = world({
    history, userText, memories,
    rpc: { proactive_propose: (a) => draftOk(a) },
    groq: (b, i) => (i === 1 && args ? toolCall(args) : groqOk("Okay, check the card.")),
  });
  const res = await chatHandler(chatReq());
  await res.text();
  return w;
}

test("reminder: 'In five minutes remind me to check on work' then 'Can you do it' keeps the work reminder, five minutes from now", async () => {
  const w = await reminderTurn({
    history: workChat, userText: "Can you do it", memories: [BTS_NOTE],
    args: { kind: "reminder", event_title: "Check on work", send_at_local: "2026-12-26T13:05" },
  });
  const saved = proposed(w);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].p_title, "Check on work");
  assert.equal(saved[0].p_due_local, "2026-12-26T13:05");
  assert.equal(saved[0].p_event_local, null);
});

test("reminder: an old BTS reminder note never reaches the prompt and cannot override a new work reminder", async () => {
  const w = await reminderTurn({
    history: workChat, userText: "Can you do it", memories: [BTS_NOTE, PEANUT_NOTE],
    args: { kind: "reminder", event_title: "Check on work", send_at_local: "2026-12-26T13:05" },
  });
  const system = systemOf(w.groq[0]);
  assert.ok(!/BTS|Singapore/i.test(system), "the reminder note is kept out of the prompt");
  assert.ok(system.includes("allergic to peanuts"), "other notes still work");
  for (const call of proposed(w)) assert.ok(!/BTS|Singapore/i.test(JSON.stringify(call)));
});

test("reminder: even if the model reaches for the BTS subject, the draft is refused and nothing is saved", async () => {
  const w = await reminderTurn({
    history: workChat, userText: "Can you do it", memories: [BTS_NOTE],
    args: { kind: "reminder", event_title: "Check BTS concert schedule in Singapore", send_at_local: "2026-12-27T09:00" },
  });
  assert.deepEqual(proposed(w), [], "no draft was created");
  const toolMessage = JSON.stringify(w.groq[1]?.messages ?? []);
  assert.ok(toolMessage.includes("Nothing was prepared") && toolMessage.includes("ONE short question"), "the model is told to ask");
});

test("reminder: a right subject with a wrongly worked out time is corrected to what the person asked for, not refused", async () => {
  const w = await reminderTurn({
    history: workChat, userText: "Can you do it", memories: [],
    args: { kind: "reminder", event_title: "Check on work", send_at_local: "2026-12-27T09:00", event_local: "2026-12-27T10:00" },
  });
  const saved = proposed(w);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].p_due_local, "2026-12-26T13:05", "five minutes from now, on the person's clock");
  assert.equal(saved[0].p_event_local, null);
  assert.equal(saved[0].p_title, "Check on work");
});

test("reminder: the exact production message is a reminder request and reaches the tool, with the tool attached", async () => {
  const w = await reminderTurn({
    history: [], userText: "Remind me in five minutes to check on work.", memories: [BTS_NOTE],
    args: { kind: "reminder", event_title: "Check on work", send_at_local: "2026-12-26T08:00" },
  });
  assert.ok(JSON.stringify(w.groq[0].tools).includes("propose_schedule"), "the tool is registered for the character");
  const system = systemOf(w.groq[0]);
  assert.ok(system.includes("Reminders and check-ins (use judgement"), "the reminder rules are in the prompt");
  assert.ok(!system.includes("You cannot set reminders"), "the character is not told it cannot set reminders");
  assert.ok(!system.includes("Profile, Notifications") || !/cannot set reminders/.test(system));
  const saved = proposed(w);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].p_title, "Check on work");
  assert.equal(saved[0].p_due_local, "2026-12-26T13:05");
});

test("reminder: nothing is saved by the model alone. Only a draft is made, and the reply is told to ask for the Confirm tap", async () => {
  const w = await reminderTurn({
    history: [], userText: "Remind me in five minutes to check on work.", memories: [],
    args: { kind: "reminder", event_title: "Check on work", send_at_local: "2026-12-26T13:05" },
  });
  assert.deepEqual([...new Set(w.rpc.filter((r) => /proactive|schedul/.test(r.name)).map((r) => r.name))], ["proactive_propose"], "no confirm, no scheduler call");
  const toolMessage = JSON.stringify(w.groq[1]?.messages ?? []);
  assert.ok(toolMessage.includes("NOT saved yet") && toolMessage.includes("Confirm"));
});

test("reminder: when Groq is busy and a backup model answers, it is NOT told reminders are impossible and gets no Profile or Notifications advice", async () => {
  const { chatHandler } = await fresh();
  mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  const w = world({
    history: [], userText: "Remind me in five minutes to check on work.", memories: [],
    groq: () => json({ error: { message: "slow down", type: "tokens", code: "rate_limit_exceeded" } }, 429, { "retry-after": "1" }),
    gemini: () => geminiOk("I could not set that just now. Send it again in a moment."),
  });
  const res = await chatHandler(chatReq());
  await res.text();
  assert.ok(w.gemini.length >= 1, "the backup model answered");
  const prompt = String(w.gemini[0].systemInstruction.parts[0].text);
  assert.ok(!prompt.includes("You cannot set reminders"), "the old refusal text is gone");
  assert.ok(!prompt.includes("look at Profile, Notifications"));
  assert.ok(prompt.includes("do work in this chat") && prompt.includes("send the request again"));
  assert.ok(prompt.includes("never say anything was set") || prompt.includes("never say anything was set, saved or scheduled"));
});

test("reminder: with reminders really switched off, the honest refusal text still applies", async () => {
  const { chatHandler } = await fresh();
  const w = world({
    history: [], userText: "Remind me in five minutes to check on work.", memories: [],
    rpc: {},
    groq: () => groqOk("ok"),
  });
  const base = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).includes("/rest/v1/proactive_settings")) return json([{ enabled: false, paused_until: null }]);
    return base(input, init);
  };
  const res = await chatHandler(chatReq());
  await res.text();
  assert.ok(systemOf(w.groq[0]).includes("You cannot set reminders"));
  assert.equal(w.groq[0].tools, undefined);
});

test("reminder: 'Can you do it' with no visible request gets no invented reminder, and the prompt says to ask", async () => {
  const w = await reminderTurn({
    history: [
      { id: OLD1, role: "user", content: "Tell me a short funny story about waking up late", attachments: null },
      { id: OLD2, role: "character", content: "Mira's alarm never rang, so she woke at 9:15.", attachments: null },
    ],
    userText: "Can you do it", memories: [BTS_NOTE],
    args: { kind: "reminder", event_title: "Check BTS concert schedule in Singapore", send_at_local: "2026-12-27T09:00" },
  });
  assert.deepEqual(proposed(w), []);
  const system = systemOf(w.groq[0]);
  assert.ok(!/BTS|Singapore/i.test(system));
  assert.ok(system.includes("ask one short question") && system.includes("never from earlier chats"), "the ask-first rules are in the prompt");
});

test("reminder: a deliberate reference to an old reminder keeps the note, nothing else changes for normal chat", async () => {
  const { reminderLib } = await fresh();
  const rows = [BTS_NOTE, PEANUT_NOTE];
  assert.deepEqual(reminderLib.withoutReminderNotes(rows, "Can you do it").map((r) => r.id), ["m1"]);
  assert.deepEqual(reminderLib.withoutReminderNotes(rows, "what was that reminder from before about?").map((r) => r.id), ["m9", "m1"]);
  const w = world({ memories: [PEANUT_NOTE], userText: "what should I cook tonight" });
  const { chatHandler } = await fresh();
  const res = await chatHandler(chatReq());
  assert.equal(res.status, 200);
  assert.ok(systemOf(w.groq[0]).includes("allergic to peanuts"));
});

test("reminder guard: subjects, delays and clock handling", async () => {
  const { reminderLib: g } = await fresh();
  const chat = ["In five minutes time remind me to check on work", "Can you do it"];
  assert.equal(g.titleIsGrounded("Check on work", chat, null), true);
  assert.equal(g.titleIsGrounded("Check BTS concert schedule in Singapore", chat, null), false);
  assert.equal(g.titleIsGrounded("Dentist appointment", ["I have the dentist tomorrow"], null), true);
  assert.equal(g.titleIsGrounded("Call mum", ["yes please"], "Want a reminder to call mum?"), true, "an offer the person just accepted");
  assert.equal(g.titleIsGrounded("reminder", chat, null), false, "a title with no subject");
  assert.equal(g.relativeDelayMs("in five minutes time"), 300000);
  assert.equal(g.relativeDelayMs("remind me in 10 mins"), 600000);
  assert.equal(g.relativeDelayMs("in an hour"), 3600000);
  assert.equal(g.relativeDelayMs("in half an hour"), 1800000);
  assert.equal(g.relativeDelayMs("tomorrow at 9"), null);
  assert.equal(g.requestedDelayMs(chat), 300000);
  assert.equal(g.requestedDelayMs(["in five minutes remind me", "actually at 3pm", "ok"]), null, "a later clock time wins");
  assert.equal(g.localNow(new Date(NOW_MS), "Africa/Lagos"), "2026-12-26T13:00");
  assert.equal(g.localNow(new Date(NOW_MS), "Not/AZone"), null);
});

test("memory writer: reminder requests are never written, refreshed or kept as threads", async () => {
  const { memoryLib } = await fresh();
  const existing = [{ id: "m9", content: BTS_NOTE.content, kind: "upcoming", mention_count: 1 }, { id: "m1", content: PEANUT_NOTE.content, kind: "fact", mention_count: 1 }];
  const out = memoryLib.checkLearnOutput({
    changes: [
      { op: "add", content: "Wants a reminder to check on work in five minutes.", kind: "upcoming", importance: 3, confidence: 0.9 },
      { op: "confirm", id: "m9" },
      { op: "update", id: "m9", content: "User wants a reminder to check on work.", importance: 3, confidence: 0.9 },
      { op: "add", content: "User wants a reminder to check BTS concert schedule in Singapore.", kind: "upcoming", importance: 3, confidence: 0.9 },
      { op: "confirm", id: "m1" },
      { op: "add", content: "Supports Arsenal.", kind: "interest", importance: 3, confidence: 0.9 },
    ],
    summary: "They chatted about their day. They asked for a reminder to check on work. They like football.",
    open_threads: ["reminder to check on work", "waiting to hear back about a job"],
  }, existing, ["remind me to check on work"]);
  assert.deepEqual(out.changes.map((c) => `${c.op}:${c.id ?? c.content}`), ["confirm:m1", "add:Supports Arsenal."]);
  assert.equal(out.summary, "They chatted about their day. They like football.");
  assert.deepEqual(out.openThreads, ["waiting to hear back about a job"]);
  assert.ok(memoryLib.buildLearnSystem("Mira").includes("Requests for a reminder"));
});

// ============================================================================ the words after a draft, and quiet hours
async function draftTurn({ now = NOW_MS, userText = "Remind me in five minutes to check on work.", args, propose, afterTool }) {
  const { chatHandler } = await fresh();
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now });
  const w = world({
    history: [], userText, memories: [],
    rpc: { proactive_propose: propose },
    groq: (b, i) => (i === 1 ? toolCall(args) : afterTool(b, i)),
  });
  const res = await chatHandler(chatReq());
  const data = await res.json();
  return { w, data };
}
const workArgs = { kind: "reminder", event_title: "Check on work", send_at_local: "2026-12-26T13:05" };
const okDraft = (extra = {}) => (a) => json({ ok: true, due_local: "Sat 26 Dec 13:05", title: a.p_title, needs_confirmation: true, quiet_conflict: false, ...extra });
const tooBusy = () => json({ error: { message: "slow down", type: "tokens", code: "rate_limit_exceeded" } }, 429);
const REFUSAL_TEXT = "I'm not able to set reminders here. You can create one in your Profile or Notifications section.";

test("draft path: a successful draft reaches the reply, which points at the card and is saved only by Confirm", async () => {
  const { w, data } = await draftTurn({ args: workArgs, propose: okDraft(), afterTool: () => groqOk("Done, check the card below and tap Confirm.") });
  assert.equal(proposed(w).length, 1);
  assert.equal(data.text, "Done, check the card below and tap Confirm.", "a good reply is kept as written");
  assert.equal(w.rpc.filter((r) => /confirm/.test(r.name)).length, 0);
});

test("draft path: if a backup model says it cannot set reminders after a successful draft, the reply is replaced with the truth", async () => {
  const { w, data } = await draftTurn({
    args: workArgs, propose: okDraft(),
    afterTool: (b, i) => (i === 2 ? tooBusy() : groqOk(REFUSAL_TEXT)),
  });
  assert.equal(proposed(w).length, 1, "the draft exists");
  assert.ok(!/not able to set|Profile|Notifications/i.test(data.text), data.text);
  assert.ok(data.text.includes("I've prepared a reminder") && data.text.includes("Check on work") && data.text.includes("1:05 PM") && /Confirm/.test(data.text));
  assert.ok(/not saved yet/.test(data.text), "it does not claim the reminder is set");
});

test("draft path: a reply that never points at the card after a successful draft is replaced too", async () => {
  const { data } = await draftTurn({ args: workArgs, propose: okDraft(), afterTool: () => groqOk("Sure thing, talk soon!") });
  assert.ok(data.text.includes("I've prepared a reminder") && /card/.test(data.text));
});

test("quiet hours: the requested time and the adjusted delivery time are both named, and nothing is called saved", async () => {
  // 00:56 in Lagos. Five minutes later is 01:01, inside the default quiet hours (22:00 to 08:00).
  const quiet = okDraft({ due_local: "Sat 26 Dec 01:01", quiet_conflict: true, quiet_end_local: "Sat 26 Dec 08:00" });
  const { w, data } = await draftTurn({
    now: Date.parse("2026-12-25T23:56:00Z"),
    args: { ...workArgs, send_at_local: "2026-12-26T01:01" }, propose: quiet,
    afterTool: (b, i) => (i === 2 ? tooBusy() : groqOk(REFUSAL_TEXT)),
  });
  const saved = proposed(w);
  assert.equal(saved[0].p_due_local, "2026-12-26T01:01", "the draft keeps the requested time. The card and the database own the adjustment");
  assert.ok(data.text.includes("You asked for 1:01 AM"), data.text);
  assert.ok(data.text.includes("inside your quiet hours") && data.text.includes("8:00 AM"), data.text);
  assert.ok(/Nothing is saved until you choose/.test(data.text));
  assert.ok(!/Profile|Notifications|not able to set/i.test(data.text));
});

test("quiet hours: a good model reply is kept, and the quiet hours fact is added only when it left it out", async () => {
  const quiet = okDraft({ due_local: "Sat 26 Dec 01:01", quiet_conflict: true, quiet_end_local: "Sat 26 Dec 08:00" });
  const base = { now: Date.parse("2026-12-25T23:56:00Z"), args: { ...workArgs, send_at_local: "2026-12-26T01:01" }, propose: quiet };
  const kept = await draftTurn({ ...base, afterTool: () => groqOk("It is late, so the card will let you choose around your quiet hours. Tap Confirm there.") });
  assert.equal(kept.data.text, "It is late, so the card will let you choose around your quiet hours. Tap Confirm there.");
  const added = await draftTurn({ ...base, afterTool: () => groqOk("Check the card and tap Confirm.") });
  assert.ok(added.data.text.startsWith("Check the card and tap Confirm.") && added.data.text.includes("You asked for 1:01 AM") && added.data.text.includes("8:00 AM"));
});

test("draft text helpers: clock times, next-day quiet end, check-ins, and no change when no draft", async () => {
  const { reminderLib: g } = await fresh();
  const draft = { kind: "reminder", title: "Check on work", requestedLocal: "2026-12-26T23:30", quietConflict: true, quietEndLabel: "Sun 27 Dec 08:00" };
  assert.ok(g.draftAcknowledgement(draft).includes("You asked for 11:30 PM") && g.draftAcknowledgement(draft).includes("Sun 27 Dec, 8:00 AM"));
  assert.equal(g.clock12(0, 5), "12:05 AM");
  assert.equal(g.clock12(12, 0), "12:00 PM");
  assert.equal(g.clock12(25, 0), null);
  assert.ok(g.draftAcknowledgement({ ...draft, kind: "follow_up", quietConflict: false, quietEndLabel: null }).includes("a check-in"));
});

test("reminder card: the sentence, the main button and the saved time all use the delivery time inside quiet hours", async () => {
  const { cardTimes } = await fresh();
  const quiet = { kind: "reminder", dueAt: "2026-12-26T00:13:00Z", eventAt: null, quietConflict: true, quietEndAt: "2026-12-26T07:00:00Z" };
  assert.equal(cardTimes.quietEndWorks(quiet), true);
  assert.equal(cardTimes.shownSendAt(quiet), quiet.quietEndAt, "the sentence names what the main button schedules");
  const normal = { ...quiet, quietConflict: false, quietEndAt: null };
  assert.equal(cardTimes.shownSendAt(normal), normal.dueAt);
  const tooLate = { ...quiet, eventAt: "2026-12-26T07:02:00Z" };
  assert.equal(cardTimes.quietEndWorks(tooLate), false, "no quiet end button when it would leave no room before the event");
  assert.equal(cardTimes.shownSendAt(tooLate), tooLate.dueAt);
});
