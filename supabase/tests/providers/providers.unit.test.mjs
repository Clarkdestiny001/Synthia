// Pure rules: classification, waiting hints, retry plans, budgets, deadlines, cooldowns and log safety.
import test from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const { providerCall: pc, longform } = await import(pathToFileURL(join(process.env.PV_BUNDLE_DIR, "all.mjs")).href);

const budget = (over = {}) => pc.createBudget("chat", { ...pc.BUDGETS.chat, ...over });

test("classifyStatus: every status lands in the right class", () => {
  const cases = [[429, "rate_limited"], [500, "server_error"], [503, "server_error"], [408, "timeout"], [401, "auth"], [402, "auth"], [403, "auth"], [404, "not_found"], [413, "too_large"], [400, "invalid"], [422, "invalid"], [418, "other"]];
  for (const [status, cls] of cases) assert.equal(pc.classifyStatus(status), cls, String(status));
  assert.equal(pc.classifyStatus(400, '{"error":{"code":"content_filter"}}'), "safety");
  assert.equal(pc.classifyStatus(400, "request was blocked for safety reasons"), "safety");
  assert.equal(pc.classifyStatus(400, "messages must not be empty"), "invalid");
});

test("Retry-After: seconds, decimals, dates, junk and the cap", () => {
  assert.equal(pc.parseRetryAfter("7"), 7000);
  assert.equal(pc.parseRetryAfter("7.66"), 7660);
  assert.equal(pc.parseRetryAfter(" 2 "), 2000);
  assert.equal(pc.parseRetryAfter("Wed, 21 Oct 2026 07:28:30 GMT", Date.parse("Wed, 21 Oct 2026 07:28:00 GMT")), 30_000);
  assert.equal(pc.parseRetryAfter("Wed, 21 Oct 2026 07:28:00 GMT", Date.parse("Wed, 21 Oct 2026 07:29:00 GMT")), 0);
  assert.equal(pc.parseRetryAfter("soon"), null);
  assert.equal(pc.parseRetryAfter(""), null);
  assert.equal(pc.parseRetryAfter(null), null);
  assert.equal(pc.parseRetryAfter("999999"), 3_600_000, "capped at one hour");
  assert.equal(pc.parseGeminiRetryDelay('{"error":{"details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"30s"}]}}'), 30_000);
  assert.equal(pc.parseGeminiRetryDelay('{"retryDelay": "0.5s"}'), 500);
  assert.equal(pc.parseGeminiRetryDelay("no hint here"), null);
  const headers = new Headers({ "retry-after": "3" });
  assert.equal(pc.retryHint(headers, '"retryDelay":"9s"'), 3000, "the header wins");
  assert.equal(pc.retryHint(new Headers(), '"retryDelay":"9s"'), 9000);
});

test("plan: a short Retry-After is honoured once on the same model", () => {
  const b = budget();
  const plan = pc.planAfterFailure("rate_limited", { retryAfterMs: 1200, budget: b, rand: () => 0 });
  assert.equal(plan.action, "retry_same");
  assert.equal(plan.delayMs, 1250, "the provider's wait plus a small jitter");
});

test("plan: a long Retry-After moves on after a pause, it never waits that long", () => {
  const b = budget();
  const plan = pc.planAfterFailure("rate_limited", { retryAfterMs: 30_000, budget: b, rand: () => 0 });
  assert.equal(plan.action, "failover");
  assert.ok(plan.delayMs > 0 && plan.delayMs <= 2000, "a short jittered pause, not an instant cascade: " + plan.delayMs);
});

test("plan: 429 with no hint also pauses before moving on", () => {
  const plan = pc.planAfterFailure("rate_limited", { retryAfterMs: null, budget: budget({ maxSameRetries: 0 }), rand: () => 0.5 });
  assert.equal(plan.action, "failover");
  assert.ok(plan.delayMs >= 250);
});

test("plan: a server error or dropped connection gets one short repeat, then moves on", () => {
  const b = budget();
  for (const cls of ["server_error", "network"]) {
    const first = pc.planAfterFailure(cls, { retryAfterMs: null, budget: b, rand: () => 0 });
    assert.equal(first.action, "retry_same", cls);
    assert.equal(first.delayMs, 400);
  }
  const spent = budget({ maxSameRetries: 0 });
  assert.equal(pc.planAfterFailure("server_error", { retryAfterMs: null, budget: spent, rand: () => 0 }).action, "failover");
});

test("plan: bad keys, bad requests and too-large requests are never repeated", () => {
  const b = budget();
  for (const cls of ["auth", "invalid", "too_large"]) {
    const plan = pc.planAfterFailure(cls, { retryAfterMs: null, budget: b });
    assert.equal(plan.action, "stop", cls);
    assert.equal(plan.crossProvider, true, "a different provider has its own key, so one bounded fallback stays possible");
  }
});

test("plan: a safety refusal stops everything, no model and no provider is asked again", () => {
  const plan = pc.planAfterFailure("safety", { retryAfterMs: null, budget: budget() });
  assert.deepEqual([plan.action, plan.crossProvider], ["stop", false]);
});

test("plan: a timeout moves on without waiting, an ended request stops", () => {
  const t = pc.planAfterFailure("timeout", { retryAfterMs: null, budget: budget() });
  assert.deepEqual([t.action, t.delayMs], ["failover", 0]);
  const a = pc.planAfterFailure("aborted", { retryAfterMs: null, budget: budget() });
  assert.deepEqual([a.action, a.crossProvider], ["stop", false]);
});

test("commitPlan: failovers and repeats are spent, and run out", async () => {
  const b = budget({ maxFailovers: 1, maxSameRetries: 1, maxSleepMs: 5000 });
  const failover = { action: "failover", delayMs: 0, crossProvider: true, reason: "x" };
  assert.equal(await pc.commitPlan(failover, b), true);
  assert.equal(await pc.commitPlan(failover, b), false, "only one failover was allowed");
  const retry = { action: "retry_same", delayMs: 0, crossProvider: true, reason: "x" };
  assert.equal(await pc.commitPlan(retry, b), true);
  assert.equal(await pc.commitPlan(retry, b), false, "only one repeat was allowed");
  assert.equal(b.failovers, 1);
});

test("commitPlan: waiting is capped by the waiting allowance", async () => {
  const b = budget({ maxSleepMs: 120 });
  const began = Date.now();
  assert.equal(await pc.commitPlan({ action: "failover", delayMs: 5000, crossProvider: true, reason: "x" }, b), true);
  assert.ok(Date.now() - began < 600, "asked to wait 5 s, allowed 120 ms");
  assert.equal(b.sleepLeftMs, 0);
});

test("commitPlan: refuses when there is not enough time left to make another call", async () => {
  const b = pc.createBudget("chat", pc.BUDGETS.chat, { deadlineAt: Date.now() + 900 });
  assert.equal(await pc.commitPlan({ action: "failover", delayMs: 0, crossProvider: true, reason: "x" }, b), false);
});

test("commitPlan: a cancelled request does not wait and does not go on", async () => {
  const b = budget();
  b.cancel();
  assert.equal(await pc.commitPlan({ action: "failover", delayMs: 2000, crossProvider: true, reason: "x" }, b), false);
});

test("beginCall: hard ceiling, and nothing after the request was cancelled", () => {
  const b = budget({ maxCalls: 2 });
  assert.equal(pc.beginCall(b, "groq"), true);
  assert.equal(pc.beginCall(b, "gemini"), true);
  assert.equal(pc.beginCall(b, "gemini"), false);
  assert.deepEqual(b.providers, ["groq", "gemini"]);
  const c = budget();
  c.cancel();
  assert.equal(pc.beginCall(c, "groq"), false);
});

test("callTimeoutMs: never past the request's own deadline", () => {
  const b = pc.createBudget("chat", pc.BUDGETS.chat, { deadlineAt: Date.now() + 5000 });
  const t = pc.callTimeoutMs(b, 20_000);
  assert.ok(t <= 4700 && t >= 1000, String(t));
  assert.equal(pc.callTimeoutMs(budget(), 15_000), 15_000, "no deadline means the wanted time");
});

test("withDeadline: a timeout aborts the underlying request and says so", async () => {
  let seen;
  const began = Date.now();
  await assert.rejects(
    pc.withDeadline(80, (signal) => new Promise((_, reject) => { seen = signal; signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))); })),
    (error) => error.name === "ProviderTimeoutError"
  );
  assert.equal(seen.aborted, true, "the request itself was aborted, not just abandoned");
  assert.ok(Date.now() - began < 500);
});

test("withDeadline: timer and listener are removed on success, on failure and on abort", async () => {
  const parent = new AbortController();
  assert.equal(await pc.withDeadline(5000, async () => "ok", parent.signal), "ok");
  assert.equal(getEventListeners(parent.signal, "abort").length, 0, "no listener left after success");
  await assert.rejects(pc.withDeadline(5000, async () => { throw new Error("boom"); }, parent.signal), /boom/);
  assert.equal(getEventListeners(parent.signal, "abort").length, 0, "no listener left after failure");
  const slow = pc.withDeadline(5000, (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))), parent.signal);
  setTimeout(() => parent.abort(), 20);
  await assert.rejects(slow, (error) => error.name === "AbortError");
  assert.equal(getEventListeners(parent.signal, "abort").length, 0, "no listener left after abort");
  const before = process.getActiveResourcesInfo().filter((n) => n === "Timeout").length;
  for (let i = 0; i < 20; i += 1) await pc.withDeadline(60_000, async () => i);
  const after = process.getActiveResourcesInfo().filter((n) => n === "Timeout").length;
  assert.ok(after <= before, `twenty finished calls left ${after - before} timers running`);
});

test("withDeadline: a parent that already ended aborts at once", async () => {
  const parent = new AbortController();
  parent.abort();
  await assert.rejects(pc.withDeadline(5000, (signal) => new Promise((_, reject) => { if (signal.aborted) reject(new DOMException("Aborted", "AbortError")); }), parent.signal), (e) => e.name === "AbortError");
});

test("classifyThrown tells a timeout, a cancelled request and a network failure apart", () => {
  assert.equal(pc.classifyThrown(new pc.ProviderTimeoutError()), "timeout");
  assert.equal(pc.classifyThrown(new DOMException("x", "TimeoutError")), "timeout");
  assert.equal(pc.classifyThrown(new DOMException("x", "AbortError")), "aborted");
  assert.equal(pc.classifyThrown(new TypeError("fetch failed")), "network");
});

test("sleep: cancelled early by the signal, and leaves no listener", async () => {
  const c = new AbortController();
  const began = Date.now();
  setTimeout(() => c.abort(), 30);
  await pc.sleep(5000, c.signal);
  assert.ok(Date.now() - began < 500);
  assert.equal(getEventListeners(c.signal, "abort").length, 0);
});

test("cooldown: only that model's own success clears it, another provider answering does not", () => {
  pc.resetProviderStateForTests();
  const key = pc.cooldownKey("groq", "openai/gpt-oss-120b");
  pc.startCooldown(key, 30_000);
  assert.ok(pc.cooldownLeftMs(key) > 29_000);
  assert.equal(pc.cooldownLeftMs(pc.cooldownKey("gemini", "gemini-3.5-flash")), 0, "the other provider has its own state");
  assert.ok(pc.cooldownLeftMs(key) > 0, "nothing else touched it");
  pc.clearCooldown(key);
  assert.equal(pc.cooldownLeftMs(key), 0);
  pc.startCooldown(key, 9_999_999);
  assert.ok(pc.cooldownLeftMs(key) <= 120_000, "capped at two minutes");
  pc.startCooldown(key, null);
  assert.ok(pc.cooldownLeftMs(key) > 0 && pc.cooldownLeftMs(key) <= 15_000, "no hint means a short default");
  pc.resetProviderStateForTests();
});

test("log lines carry labels and numbers only: free text, keys and sentences are dropped", () => {
  const lines = [];
  const real = { log: console.log, warn: console.warn };
  console.log = (...a) => lines.push(a);
  console.warn = (...a) => lines.push(a);
  try {
    pc.logAttempt({
      feature: "chat", provider: "groq", model: "openai/gpt-oss-120b", attempt: 1, status: 429, durationMs: 120, outcome: "rate_limited",
      retryAfterMs: 2000, next: "failover", reason: "Bearer gsk_SECRET and the user said hello to Mira",
    });
    pc.logAttempt({ feature: "gsk_abcdefghijklmnop secret words", provider: "groq", model: "model with spaces", attempt: 1, status: null, durationMs: 5, outcome: "ok" });
  } finally {
    console.log = real.log;
    console.warn = real.warn;
  }
  const text = JSON.stringify(lines);
  assert.ok(!text.includes("gsk_"), text);
  assert.ok(!text.includes("hello"), text);
  assert.ok(!text.includes("Bearer"), text);
  assert.ok(!text.includes("secret words"), text);
  assert.ok(text.includes("openai/gpt-oss-120b") && text.includes("rate_limited"));
  assert.equal(pc.safeLabel("ok_label-1.2:x/y"), "ok_label-1.2:x/y");
  assert.equal(pc.safeLabel("has space"), null);
});

test("streaming wrapper: a failed job becomes an error body, never an unhandled rejection", async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    const res = longform.keepAliveResponse(Promise.reject(new Error("provider exploded")));
    const body = JSON.parse((await res.text()).trim());
    assert.equal(body.failedStatus, 500);
    assert.ok(!JSON.stringify(body).includes("exploded"), "the error text is not forwarded");
    await new Promise((r) => setTimeout(r, 30));
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepEqual(unhandled, []);
});

test("streaming wrapper: a person who leaves cancels the work and nothing throws afterwards", async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  let cancelled = 0;
  let finish;
  const work = new Promise((resolve) => { finish = resolve; });
  try {
    const res = longform.keepAliveResponse(work, () => { cancelled += 1; });
    const reader = res.body.getReader();
    await reader.read();
    await reader.cancel();
    assert.equal(cancelled, 1, "the cancel hook ran");
    finish(new Response(JSON.stringify({ text: "late answer" })));
    await new Promise((r) => setTimeout(r, 50));
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepEqual(unhandled, [], "writing to the closed stream was swallowed");
});

test("streaming wrapper: a normal finish still delivers the JSON", async () => {
  const res = longform.keepAliveResponse(Promise.resolve(new Response(JSON.stringify({ text: "hi" }))));
  assert.deepEqual(JSON.parse((await res.text()).trim()), { text: "hi" });
});

test("isCodeFollowUp: a short retry or change right after code gets the long budget, other chat does not", () => {
  const code = "Here you go.\n\n```html index.html\n<p>hi</p>\n```\n\nDone.";
  const cut = "Here.\n\n```html index.html\n<p>hi</p>\n```\n\n⚠️ Cut off in a code block. The code above stops partway and is not complete. Send \"continue\" and I will pick up from where it stopped.";
  assert.equal(longform.isCodeFollowUp("Ok can you try again if you can run it", code), true);
  assert.equal(longform.isCodeFollowUp("make it blue", code), true);
  assert.equal(longform.isCodeFollowUp("add a footer please", code), true);
  assert.equal(longform.isCodeFollowUp("try again", cut), true);
  // No code before it, or an ordinary question, or a long message: nothing changes.
  assert.equal(longform.isCodeFollowUp("try again", "Sure, how was your day?"), false);
  assert.equal(longform.isCodeFollowUp("try again", null), false);
  assert.equal(longform.isCodeFollowUp("thanks, what does the header do?", code), false);
  assert.equal(longform.isCodeFollowUp("make ".repeat(40), code), false);
});
