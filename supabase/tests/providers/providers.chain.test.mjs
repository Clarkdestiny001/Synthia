// The provider chain (Groq, then Gemini) with a scripted network. Nothing leaves this process, no key is real.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const KEYS = { groq: "gsk_TESTKEY_MUST_NEVER_BE_LOGGED", gemini: "AIzaTESTKEY_MUST_NEVER_BE_LOGGED" };
process.env.GROQ_API_KEY = KEYS.groq;
process.env.GEMINI_API_KEY = KEYS.gemini;
process.env.VITE_SUPABASE_URL = "https://test.supabase.invalid";
process.env.VITE_SUPABASE_ANON_KEY = "anon-test";
delete process.env.GROQ_MODEL;
delete process.env.GEMINI_MODEL;

const url = pathToFileURL(join(process.env.PV_BUNDLE_DIR, "all.mjs")).href;
let n = 0;
const fresh = () => import(url + "?i=" + ++n); // fresh module state per test (cooldowns, last working model)

const realFetch = globalThis.fetch;
const realRandom = Math.random;
test.beforeEach(() => { Math.random = () => 0; });
test.afterEach(() => { globalThis.fetch = realFetch; Math.random = realRandom; });

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const groqOk = (text) => json({ choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }], usage: {} });
const groq429 = (retryAfter) => json({ error: { message: "Rate limit reached", code: "rate_limit_exceeded" } }, 429, retryAfter === undefined ? {} : { "retry-after": String(retryAfter) });
const geminiOk = (text) => json({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: {} });
const hang = (init) => new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));

/** Scripted network. `groq(body, count)` and `gemini(body, count)` answer; every call is recorded. */
function net({ groq = () => groqOk("Groq reply."), gemini = () => geminiOk("Gemini reply.") } = {}) {
  const w = { calls: [], groq: [], gemini: [], signals: [] };
  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    w.signals.push(init.signal);
    if (u.includes("api.groq.com")) {
      const body = JSON.parse(init.body);
      w.groq.push(body);
      w.calls.push("groq:" + body.model);
      return groq(body, w.groq.length, init);
    }
    if (u.includes("generativelanguage.googleapis.com")) {
      const body = JSON.parse(init.body);
      w.gemini.push(body);
      w.calls.push("gemini:" + (u.match(/models\/([^:]+):/) || [])[1]);
      return gemini(body, w.gemini.length, init);
    }
    throw new Error("unexpected network call: " + u);
  };
  return w;
}

const prompts = { withTools: "You are Mira.", plain: "You are Mira." };
const ask = (chat, tier = "standard") => chat.generateText("You are Mira.", [], "hello", tier);

function capture() {
  const lines = [];
  const real = { log: console.log, warn: console.warn, error: console.error };
  const take = (...a) => lines.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  console.log = take; console.warn = take; console.error = take;
  return { lines, stop: () => { console.log = real.log; console.warn = real.warn; console.error = real.error; } };
}

// 1 ---------------------------------------------------------------------------------------------
test("success: one call, no fallback, the answer is returned", async () => {
  const { chat } = await fresh();
  const w = net();
  const r = await ask(chat);
  assert.equal(r.ok, true);
  assert.equal(r.text, "Groq reply.");
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b"]);
});

test("success on Gemini when Groq is not configured", async () => {
  const { chat } = await fresh();
  const saved = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    const w = net();
    const r = await ask(chat);
    assert.equal(r.ok, true);
    assert.deepEqual(w.calls, ["gemini:gemini-3.5-flash"]);
  } finally { process.env.GROQ_API_KEY = saved; }
});

// 3, 5 -------------------------------------------------------------------------------------------
test("429 with a short Retry-After: the same model is asked once more after that wait, not the next model", async () => {
  const { chat } = await fresh();
  const w = net({ groq: (b, i) => (i === 1 ? groq429("0.3") : groqOk("second try worked")) });
  const began = Date.now();
  const r = await chat.callGroq(prompts, [], "hello", "standard", null);
  const took = Date.now() - began;
  assert.equal(r.ok, true);
  assert.equal(r.text, "second try worked");
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-120b"]);
  assert.ok(took >= 280, "the provider's 0.3 s wait was honoured, took " + took);
  assert.ok(took < 1500);
});

test("429 with a long Retry-After: not waited out, the next model is tried after a pause, and the first is left alone for a while", async () => {
  const { chat } = await fresh();
  const w = net({ groq: (b) => (b.model.endsWith("120b") ? groq429(30) : groqOk("from 20b")) });
  const began = Date.now();
  const r = await ask(chat);
  assert.equal(r.ok, true);
  assert.equal(r.text, "from 20b");
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-20b"]);
  assert.ok(Date.now() - began >= 240, "a pause came before the next model, it was not instant");
  // The next message, a moment later: the busy model is skipped without being asked.
  w.calls.length = 0;
  const r2 = await ask(chat);
  assert.equal(r2.ok, true);
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-20b"], "no new call to the model that said slow down");
});

test("429 on every Groq model: exactly one move to Gemini, after a pause, and the whole thing is bounded", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => groq429(45), gemini: () => geminiOk("Gemini saved it") });
  const began = Date.now();
  const r = await ask(chat);
  assert.equal(r.ok, true);
  assert.equal(r.text, "Gemini saved it");
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-20b", "gemini:gemini-3.5-flash"]);
  assert.ok(Date.now() - began >= 500, "pauses came between the three calls");
});

// 4 ---------------------------------------------------------------------------------------------
test("5xx everywhere: bounded, no storm, and the failure is reported", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ error: "down" }, 503), gemini: () => json({ error: "down" }, 500) });
  const r = await ask(chat);
  assert.equal(r.ok, false);
  assert.ok(w.calls.length <= 5, "the background budget allows at most 5 calls, saw " + w.calls.length + ": " + w.calls.join(", "));
  assert.equal(w.calls.filter((c) => c.startsWith("gemini")).length, 1, "Gemini is asked once, not repeatedly");
});

test("ordinary chat: a 500 is repeated once on the same model, then moves on, within the chat call ceiling", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ error: "down" }, 500) });
  const r = await chat.callGroq(prompts, [], "hello", "standard", null);
  assert.equal(r.ok, false);
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-20b"]);
  assert.ok(w.calls.length <= 8);
});

// 6 ---------------------------------------------------------------------------------------------
test("401: no repeat, no other Groq model, one bounded move to Gemini, and the person sees 'unavailable'", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ error: { message: "Invalid API Key" } }, 401), gemini: () => json({ error: { message: "API key not valid" } }, 403) });
  const r = await ask(chat);
  assert.equal(r.ok, false);
  assert.equal(r.status, 503, "a configuration failure is not shown as 'busy'");
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b", "gemini:gemini-3.5-flash"]);
});

test("402 and 403 are configuration failures too, and are not repeated", async () => {
  for (const status of [402, 403]) {
    const { chat } = await fresh();
    const w = net({ groq: () => json({ error: {} }, status) });
    const r = await chat.callGroq(prompts, [], "hello", "standard", null);
    assert.equal(r.ok, false);
    assert.equal(r.cls, "auth");
    assert.equal(w.calls.length, 1, String(status));
  }
});

test("400 invalid request: not repeated and not sent to the next Groq model, one bounded fallback only", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ error: { message: "messages: bad shape" } }, 400) });
  const r = await ask(chat);
  assert.equal(r.ok, true, "Gemini still answers, as before");
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b", "gemini:gemini-3.5-flash"]);
});

test("413 request too large: not repeated, not sent to a model with the same limit", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ error: { message: "Request too large" } }, 413) });
  const r = await chat.callGroq(prompts, [], "hello", "standard", null);
  assert.equal(r.ok, false);
  assert.equal(r.cls, "too_large");
  assert.equal(w.calls.length, 1);
});

// 8 ---------------------------------------------------------------------------------------------
test("safety refusal from Groq: never repeated, never sent to another model or provider", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ choices: [{ message: { role: "assistant", content: "" }, finish_reason: "content_filter" }] }) });
  const r = await ask(chat);
  assert.equal(r.ok, false);
  assert.equal(w.calls.length, 1, w.calls.join(", "));
  assert.equal(w.gemini.length, 0);
});

test("safety refusal from Gemini: one call, no repeat", async () => {
  const { chat } = await fresh();
  const saved = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    const w = net({ gemini: () => json({ promptFeedback: { blockReason: "SAFETY" } }) });
    const r = await ask(chat);
    assert.equal(r.ok, false);
    assert.equal(w.gemini.length, 1);
    const r2 = net({ gemini: () => json({ candidates: [{ finishReason: "PROHIBITED_CONTENT" }] }) });
    const second = await ask(chat);
    assert.equal(second.ok, false);
    assert.equal(r2.gemini.length, 1);
  } finally { process.env.GROQ_API_KEY = saved; }
});

test("a 400 that names a safety block is treated as a refusal, not as a bad request to retry elsewhere", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ error: { message: "request blocked by content_policy" } }, 400) });
  const r = await ask(chat);
  assert.equal(r.ok, false);
  assert.equal(w.calls.length, 1);
});

// 2 ---------------------------------------------------------------------------------------------
test("timeout: the request is really aborted, one call only, and it ends quickly", async () => {
  const { chat, providerCall: pc } = await fresh();
  const w = net({ groq: (b, i, init) => hang(init) });
  const budget = pc.createBudget("chat", pc.BUDGETS.chat, { deadlineAt: Date.now() + 1500 });
  const began = Date.now();
  const r = await chat.callGroq(prompts, [], "hello", "standard", null, undefined, undefined, budget);
  assert.equal(r.ok, false);
  assert.equal(r.cls, "timeout");
  assert.equal(w.signals[0].aborted, true, "the fetch itself was aborted, not left running");
  assert.equal(w.calls.length, 1, "no time is left for another model");
  assert.ok(Date.now() - began < 2600);
  assert.equal(r.response.status, 504);
});

test("timeout while the body is still arriving is also cut off", async () => {
  const { chat, providerCall: pc } = await fresh();
  const w = net({
    groq: (b, i, init) => {
      const body = new ReadableStream({ start(c) { init.signal.addEventListener("abort", () => c.error(new DOMException("Aborted", "AbortError"))); } });
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const budget = pc.createBudget("chat", pc.BUDGETS.chat, { deadlineAt: Date.now() + 1500 });
  const r = await chat.callGroq(prompts, [], "hello", "standard", null, undefined, undefined, budget);
  assert.equal(r.ok, false);
  assert.equal(r.cls, "timeout", "headers arrived but the body never did");
  assert.equal(w.signals[0].aborted, true);
});

test("the person leaves: work stops at once and nothing else is asked", async () => {
  const { chat, providerCall: pc } = await fresh();
  const w = net({ groq: (b, i, init) => hang(init) });
  const budget = pc.createBudget("chat", pc.BUDGETS.chat, { deadlineAt: Date.now() + 20_000 });
  const run = chat.callGroq(prompts, [], "hello", "standard", null, undefined, undefined, budget);
  setTimeout(() => budget.cancel(), 80);
  const began = Date.now();
  const r = await run;
  assert.equal(r.ok, false);
  assert.equal(r.cls, "aborted");
  assert.ok(Date.now() - began < 800);
  assert.equal(w.signals[0].aborted, true, "the upstream request was aborted, it does not keep running");
  assert.equal(w.calls.length, 1);
});

// 9 ---------------------------------------------------------------------------------------------
test("a cancelled request does not go on to Gemini", async () => {
  const { chat, providerCall: pc } = await fresh();
  const w = net({ groq: (b, i, init) => hang(init) });
  const budget = pc.createBudget("chat", pc.BUDGETS.chat, { deadlineAt: Date.now() + 20_000 });
  setTimeout(() => budget.cancel(), 60);
  const r = await chat.callGroq(prompts, [], "hello", "standard", null, undefined, undefined, budget);
  assert.equal(r.crossProvider === false || r.cls === "aborted", true);
  assert.equal(w.gemini.length, 0);
});

// 7 ---------------------------------------------------------------------------------------------
test("fallback is bounded: the model list is the two supported gpt-oss models, then Gemini, and never the shut down Llama", async () => {
  const { chat } = await fresh();
  const w = net({ groq: () => json({ error: { message: "The model does not exist", code: "model_not_found" } }, 404), gemini: () => geminiOk("ok") });
  const r = await ask(chat);
  assert.equal(r.ok, true);
  assert.deepEqual(w.calls, ["groq:openai/gpt-oss-120b", "groq:openai/gpt-oss-20b", "gemini:gemini-3.5-flash"]);
  assert.ok(!w.calls.some((c) => c.includes("llama")));
});

test("no request in any scenario names the shut down Llama model", async () => {
  const { chat } = await fresh();
  const w = net({ groq: (b, i) => (i % 2 ? groq429(1) : json({ error: "x" }, 500)), gemini: () => json({}, 500) });
  await ask(chat);
  await ask(chat, "light");
  await chat.callGroq(prompts, [], "hello", "deep", null);
  assert.ok(w.groq.every((b) => !String(b.model).includes("llama")));
});

// Gemini's own wait --------------------------------------------------------------------------------
test("Gemini 429 with a retryDelay in the body: that model is left alone for the wait it asked for", async () => {
  const { chat } = await fresh();
  const saved = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    const w = net({ gemini: () => json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "30s" }] } }, 429) });
    const r = await ask(chat);
    assert.equal(r.ok, false);
    assert.equal(r.status, 429);
    assert.equal(w.gemini.length, 1, "30 s is too long to wait, so no repeat");
    const r2 = await ask(chat);
    assert.equal(r2.ok, false);
    assert.equal(w.gemini.length, 1, "and the next message does not hit it again while it rests");
  } finally { process.env.GROQ_API_KEY = saved; }
});

test("an answer from Gemini does not make Groq look healthy: Groq stays resting", async () => {
  const { chat, providerCall: pc } = await fresh();
  const w = net({ groq: () => groq429(60), gemini: () => geminiOk("Gemini again") });
  await ask(chat);
  assert.ok(pc.cooldownLeftMs(pc.cooldownKey("groq", "openai/gpt-oss-120b")) > 0);
  w.calls.length = 0;
  const r = await ask(chat);
  assert.equal(r.ok, true);
  assert.ok(!w.calls.some((c) => c.startsWith("groq")), "no call went to Groq while it rests: " + w.calls.join(", "));
  assert.ok(pc.cooldownLeftMs(pc.cooldownKey("groq", "openai/gpt-oss-120b")) > 0, "Gemini answering cleared nothing");
});

// Streaming-style failure: the body dies half way ---------------------------------------------------
test("a response that dies while its body is read counts as a failed call and the next model answers", async () => {
  const { chat } = await fresh();
  const w = net({
    groq: (b, i) =>
      i === 1
        ? new Response(new ReadableStream({ start(c) { c.error(new TypeError("terminated")); } }), { status: 200, headers: { "content-type": "application/json" } })
        : groqOk("recovered"),
  });
  const r = await ask(chat);
  assert.equal(r.ok, true);
  assert.equal(r.text, "recovered");
  assert.equal(w.calls.length, 2);
});

// Actions must not run twice ------------------------------------------------------------------------
test("an action tool that already ran is never offered again to a later model", async () => {
  const { chat } = await fresh();
  let runs = 0;
  const tools = {
    defs: [{ type: "function", function: { name: "report_issue", parameters: { type: "object", properties: {} } } }],
    run: async () => { runs += 1; return { ok: true, message: "Done. The issue was saved." }; },
  };
  const w = net({
    groq: (b, i) => {
      if (i === 1) return json({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "report_issue", arguments: "{}" } }] }, finish_reason: "tool_calls" }] });
      if (b.model.endsWith("120b")) return groq429(60);
      return groqOk("I have passed that on.");
    },
  });
  const r = await chat.callGroq({ withTools: "You are Mira.", plain: "You are Mira." }, [], "please report this", "standard", tools);
  assert.equal(r.ok, true);
  assert.equal(runs, 1, "the action ran exactly once");
  const last = w.groq[w.groq.length - 1];
  assert.equal(last.model, "openai/gpt-oss-20b");
  assert.equal(last.tools, undefined, "the next model got no tools, so it cannot repeat the action");
  assert.equal(r.toolOk, true, "the reply may truthfully speak of the action");
});

// 10 ---------------------------------------------------------------------------------------------
test("no key, no prompt, no reply text and no provider error text reaches the logs, in any failure", async () => {
  const SECRET_TEXT = ["SENTINEL_USER_WORDS_xyz", "SENTINEL_PROVIDER_BODY_xyz", "SENTINEL_REPLY_xyz", "SENTINEL_HISTORY_xyz"];
  const scenarios = {
    ok: { groq: () => groqOk("SENTINEL_REPLY_xyz") },
    rate: { groq: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz" } }, 429, { "retry-after": "40" }), gemini: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz" } }, 429) },
    server: { groq: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz" } }, 500), gemini: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz" } }, 503) },
    auth: { groq: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz Bearer " + KEYS.groq } }, 401), gemini: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz " + KEYS.gemini } }, 403) },
    invalid: { groq: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz" } }, 400), gemini: () => json({ error: { message: "SENTINEL_PROVIDER_BODY_xyz" } }, 400) },
    safety: { groq: () => json({ choices: [{ message: { content: "" }, finish_reason: "content_filter" }] }) },
    empty: { groq: () => json({ choices: [{ message: { content: "" }, finish_reason: "stop" }] }), gemini: () => json({ candidates: [] }) },
    network: { groq: () => { throw new TypeError("fetch failed SENTINEL_PROVIDER_BODY_xyz " + KEYS.groq); }, gemini: () => { throw new TypeError("fetch failed"); } },
  };
  const cap = capture();
  try {
    for (const [name, handlers] of Object.entries(scenarios)) {
      const { chat } = await fresh();
      net(handlers);
      await chat.generateText("SENTINEL_USER_WORDS_xyz system", [{ role: "user", content: "SENTINEL_HISTORY_xyz" }], "SENTINEL_USER_WORDS_xyz", "standard");
      await chat.callGroq({ withTools: "SENTINEL_USER_WORDS_xyz", plain: "SENTINEL_USER_WORDS_xyz" }, [{ role: "user", content: "SENTINEL_HISTORY_xyz" }], "SENTINEL_USER_WORDS_xyz", "standard", null);
    }
  } finally { cap.stop(); }
  const text = cap.lines.join("\n");
  assert.ok(cap.lines.length > 10, "the run produced log lines to check");
  for (const bad of [...SECRET_TEXT, KEYS.groq, KEYS.gemini, "Bearer", "authorization"]) assert.ok(!text.includes(bad), "found in logs: " + bad);
  assert.ok(text.includes("[ai] attempt"), "diagnostics were written");
  assert.ok(text.includes("rate_limited") && text.includes("timeout") === false);
});

test("diagnostics say provider, model, status, duration, class and whether a fallback was tried", async () => {
  const { chat } = await fresh();
  net({ groq: () => groq429(45), gemini: () => geminiOk("ok") });
  const cap = capture();
  try { await ask(chat); } finally { cap.stop(); }
  const text = cap.lines.join("\n");
  assert.match(text, /\[ai\] attempt/);
  assert.match(text, /provider: 'groq'|"provider":"groq"|provider: "groq"/);
  assert.match(text, /rate_limited/);
  assert.match(text, /status: 429|"status":429/);
  assert.match(text, /durationMs/);
  assert.match(text, /\[ai\] request_done/);
  assert.match(text, /fallbackAttempted: true|"fallbackAttempted":true/);
  assert.match(text, /ok: true|"ok":true/);
});
