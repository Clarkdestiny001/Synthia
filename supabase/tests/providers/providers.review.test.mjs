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
