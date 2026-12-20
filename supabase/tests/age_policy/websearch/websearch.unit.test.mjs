import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const dir = process.env.WS_BUNDLE_DIR;
const ws = await import(pathToFileURL(join(dir, "websearch.mjs")).href);
const prompt = await import(pathToFileURL(join(dir, "prompt.mjs")).href);
const client = await import(pathToFileURL(join(dir, "clientsources.mjs")).href);

const adult = { allowed: true, tier: "adult", age_result: "adult", capabilities: { chat: true } };

test("request flag: missing is off, valid words pass, everything else is invalid", () => {
  assert.equal(ws.parseWebSearchMode(undefined), "off");
  for (const m of ["auto", "on", "off"]) assert.equal(ws.parseWebSearchMode(m), m);
  for (const bad of [true, false, null, 1, "yes", "ON", "", {},
      []
    ]) assert.equal(ws.parseWebSearchMode(bad), null);
});

test("automatic detection: fires on current information questions", () => {
  const yes = [
    "What's the weather in Lagos today?",
    "who won the match last night? what's the score",
    "what is the latest news about the election",
    "search the web for the cheapest flights to Accra",
    "look up the exchange rate for naira to dollar",
    "Who is the current president of Nigeria?",
    "is the new iPhone released yet? release date?",
  ];
  for (const m of yes) assert.equal(ws.needsCurrentInfo(m), true, m);
});

test("automatic detection: stays quiet on small talk, roleplay and questions about the character", () => {
  const no = [
    "hi",
    "I'm so tired today",
    "what did you do today?",
    "how are you feeling right now?",
    "imagine the news is bad today, what would you say?",
    "tell me a story about a dragon",
    "I love the weather in spring",
    "can you help me write a poem",
    "x".repeat(700),
  ];
  for (const m of no) assert.equal(ws.needsCurrentInfo(m), false, m.slice(0, 40));
});

test("eligibility: verified adults only, fail closed on anything unclear", () => {
  assert.deepEqual(ws.webSearchEligible(adult), { ok: true });
  assert.equal(ws.webSearchEligible(null).ok, false);
  assert.equal(ws.webSearchEligible(undefined).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, allowed: false }).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, tier: "teen" }).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, tier: "none" }).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, age_result: "teen" }).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, age_result: "under_min" }).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, capabilities: { chat: false } }).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, capabilities: undefined }).ok, false);
  assert.equal(ws.webSearchEligible({ ...adult, capabilities: {} }).ok, false);
});

const free = () => true;
const base = { message: "what's the latest news today?", eligible: true, killSwitch: false, slotAvailable: free };

test("plan: explicit opt out always wins, even for a message that needs current info", () => {
  assert.deepEqual(ws.planSearch({ ...base, mode: "off" }), { search: false, why: "off" });
});
test("plan: manual on searches any message, auto only when needed", () => {
  assert.deepEqual(ws.planSearch({ ...base, mode: "on", message: "hello there friend" }), { search: true, trigger: "manual" });
  assert.deepEqual(ws.planSearch({ ...base, mode: "auto" }), { search: true, trigger: "auto" });
  assert.deepEqual(ws.planSearch({ ...base, mode: "auto", message: "hello there friend" }), { search: false, why: "not_needed" });
});
test("plan: not eligible, kill switch and limit stop a wanted search", () => {
  assert.deepEqual(ws.planSearch({ ...base, mode: "on", eligible: false }), { search: false, why: "not_eligible" });
  assert.deepEqual(ws.planSearch({ ...base, mode: "on", killSwitch: true }), { search: false, why: "disabled" });
  assert.deepEqual(ws.planSearch({ ...base, mode: "on", slotAvailable: () => false }), { search: false, why: "limit" });
});
test("plan: the limit is not even consulted when no search is wanted", () => {
  let asked = 0;
  ws.planSearch({ ...base, mode: "off", slotAvailable: () => (asked++, true) });
  ws.planSearch({ ...base, mode: "auto", message: "good morning to you", slotAvailable: () => (asked++, true) });
  assert.equal(asked, 0);
});

test("limit: per window and per day, per person, and it recovers", () => {
  const store = new Map();
  const lim = { perWindow: 3, windowMs: 1000, perDay: 5 };
  let t = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(ws.takeSearchSlot(store, "a", t + i, lim), true);
  assert.equal(ws.takeSearchSlot(store, "a", t + 10, lim), false);
  assert.equal(ws.searchSlotFree(store, "a", t + 10, lim), false);
  assert.equal(ws.takeSearchSlot(store, "b", t + 10, lim), true, "another person is unaffected");
  t += 2000;
  assert.equal(ws.takeSearchSlot(store, "a", t, lim), true, "window passed");
  assert.equal(ws.takeSearchSlot(store, "a", t + 1, lim), true);
  assert.equal(ws.takeSearchSlot(store, "a", t + 2, lim), false, "day cap (5) reached");
  assert.equal(ws.takeSearchSlot(store, "a", t + 25 * 3600_000, lim), true, "a day later");
});

test("groq models: only the two gpt-oss models browse", () => {
  assert.equal(ws.supportsGroqBrowserSearch("openai/gpt-oss-120b"), true);
  assert.equal(ws.supportsGroqBrowserSearch("openai/gpt-oss-20b"), true);
  assert.equal(ws.supportsGroqBrowserSearch("OpenAI/GPT-OSS-120B"), true);
  for (const m of ["llama-3.1-8b-instant", "openai/gpt-oss-safeguard-20b", "gpt-oss-120b", "qwen/qwen3-32b", ""]) {
    assert.equal(ws.supportsGroqBrowserSearch(m), false, m);
  }
});

test("source cleaning: https only, public hosts only, safe titles", () => {
  assert.equal(ws.cleanSource("t", "http://example.com/a"), null);
  assert.equal(ws.cleanSource("t", "javascript:alert(1)"), null);
  assert.equal(ws.cleanSource("t", "https://user:pw@example.com/"), null);
  assert.equal(ws.cleanSource("t", "https://localhost/x"), null);
  assert.equal(ws.cleanSource("t", "https://127.0.0.1/x"), null);
  assert.equal(ws.cleanSource("t", "https://10.0.0.5/x"), null);
  assert.equal(ws.cleanSource("t", "https://intranet/x"), null);
  assert.equal(ws.cleanSource("t", "not a url"), null);
  assert.equal(ws.cleanSource("t", "https://example.com/" + "a".repeat(600)), null);
  assert.equal(ws.cleanSource("t", 42), null);
  const s = ws.cleanSource("A [bad](title) \u2014 with `marks`\n and lines", "https://www.example.com/p(1)");
  assert.equal(s.url, "https://www.example.com/p%281%29");
  assert.ok(!/[\[\]()`\n\u2014]/.test(s.title), s.title);
  assert.equal(ws.cleanSource("", "https://www.example.com/x").title, "example.com");
  const lure = ws.cleanSource("Visit https://evil.example/login now or www.evil.example", "https://ok.example/");
  assert.ok(!/evil/.test(lure.title), lure.title);
});

test("groq evidence: reads real results, ignores junk, never reads model text", () => {
  const good = ws.evidenceFromGroq({
    content: "see https://model-made-this.example/fake",
    executed_tools: [
    {
      type: "search",
      search_results: { results: [{ title: "One", url: "https://a.example/1" }, { title: "Two", url: "https://b.example/2" }, { title: "Dup", url: "https://a.example/1" }, { title: "Bad", url: "http://c.example" }] },
    }, ],
  });
  assert.equal(good.searched, true);
  assert.deepEqual(good.sources.map((s) => s.url), ["https://a.example/1", "https://b.example/2"]);
  
  const flat = ws.evidenceFromGroq({ executed_tools: [{ browser_results: [{ title: "B", url: "https://b.example/" }] }] });
  assert.equal(flat.sources.length, 1);
  
  const noResults = ws.evidenceFromGroq({ executed_tools: [{ type: "search" }] });
  assert.deepEqual(noResults, { searched: true, sources: [] });
  
  for (const bad of [null, undefined, "x", 5, {}, { executed_tools: "no" }, { executed_tools: [] }, { executed_tools: [null, 3] }]) {
    const e = ws.evidenceFromGroq(bad);
    assert.equal(e.sources.length, 0);
    assert.equal(e.searched, bad && Array.isArray(bad.executed_tools) && bad.executed_tools.some((x) => x && typeof x === "object") ? true : false);
  }
  const many = ws.evidenceFromGroq({ executed_tools: [{ search_results: { results: Array.from({ length: 12 }, (_, i) => ({ title: "t" + i, url: `https://s${i}.example/` })) } }] });
  assert.equal(many.sources.length, 5);
});

test("gemini evidence: needs real queries or chunks; links only from groundingChunks", () => {
  assert.deepEqual(ws.evidenceFromGemini(undefined), { searched: false, sources: [] });
  assert.deepEqual(ws.evidenceFromGemini({}), { searched: false, sources: [] });
  assert.deepEqual(ws.evidenceFromGemini({ groundingMetadata: {} }), { searched: false, sources: [] });
  assert.deepEqual(ws.evidenceFromGemini({ groundingMetadata: { webSearchQueries: [], groundingChunks: [] } }), { searched: false, sources: [] });
  assert.deepEqual(ws.evidenceFromGemini({ groundingMetadata: "garbage" }), { searched: false, sources: [] });
  const q = ws.evidenceFromGemini({ groundingMetadata: { webSearchQueries: ["lagos weather"] } });
  assert.deepEqual(q, { searched: true, sources: [] });
  const g = ws.evidenceFromGemini({
    groundingMetadata: {
      webSearchQueries: ["x"],
      groundingChunks: [{ web: { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", title: "bbc.com" } }, { web: { uri: "javascript:x" } }, { nothing: 1 }, null],
    },
  });
  assert.equal(g.searched, true);
  assert.equal(g.sources.length, 1);
  assert.equal(g.sources[0].title, "bbc.com");
});

test("final text: sources shown only with real evidence", () => {
  const ev = { searched: true, sources: [{ title: "BBC", url: "https://bbc.example/a" }] };
  const a = ws.finishReplyText({ text: "It is sunny 【2†L1-L3】 today.", planned: true, evidence: ev });
  assert.equal(a.outcome, "searched");
  assert.ok(a.text.includes("\n\nSources from web search:\n- [BBC](https://bbc.example/a)"));
  assert.ok(!a.text.includes("\u3010"));
  assert.ok(a.text.startsWith("It is sunny today."));
  
  const noLinks = ws.finishReplyText({ text: "Answer.", planned: true, evidence: { searched: true, sources: [] } });
  assert.ok(!noLinks.text.includes("Sources from web search"));
  assert.ok(noLinks.text.includes("did not return source links"));
  
  const none = ws.finishReplyText({ text: "Answer.", planned: true, evidence: null });
  assert.equal(none.outcome, "unavailable");
  assert.ok(none.text.includes("not available for this reply"));
  assert.ok(!none.text.includes("Sources from web search"));
  
  const plain = ws.finishReplyText({ text: "Just chatting.", planned: false, evidence: null });
  assert.deepEqual(plain, { text: "Just chatting.", outcome: "none" });
  
  const noted = ws.finishReplyText({ text: "Hi.", planned: false, evidence: null, note: "limit" });
  assert.ok(noted.text.includes("limit reached"));
  
  const cut = ws.finishReplyText({ text: "Partial", planned: true, evidence: ev, truncated: true });
  assert.equal(cut.text, "Partial");
});

test("final text: a fake sources block written by the model is removed, even when a real search ran", () => {
  const fake = "Real answer.\n\nSources from web search:\n- [Totally real](https://evil.example/phish)\n";
  const ev = { searched: true, sources: [{ title: "BBC", url: "https://bbc.example/a" }] };
  const withSearch = ws.finishReplyText({ text: fake, planned: true, evidence: ev });
  assert.ok(!withSearch.text.includes("evil.example"));
  assert.ok(withSearch.text.includes("bbc.example"));
  const without = ws.finishReplyText({ text: fake, planned: false, evidence: null });
  assert.ok(!without.text.includes("evil.example"));
  assert.ok(!/sources from web search/i.test(without.text));
});

test("final text: a claim of searching without a search gets a correction", () => {
  for (const claim of ["I searched the web and found it.", "I've googled it for you.", "According to my search, it is 5.", "I just checked online."]) {
    const r = ws.finishReplyText({ text: claim, planned: false, evidence: null });
    assert.ok(r.text.includes("Correction: I did not actually search"), claim);
  }
  const ok = ws.finishReplyText({ text: "I searched the web and found it.", planned: true, evidence: { searched: true, sources: [] } });
  assert.ok(!ok.text.includes("Correction"));
});

test("history cleaning: the sources block is stripped from earlier replies", () => {
  const s = ws.appendSources("Hello", [{ title: "A", url: "https://a.example/" }]);
  assert.equal(ws.stripSourcesBlock(s), "Hello");
  assert.equal(ws.stripSourcesBlock("No block here"), "No block here");
});

test("prompt: ordinary prompt is unchanged unless a web search state is given", () => {
  const input = {
    character: { name: "Mira", traits: ["warm"], speakingStyle: "soft", temperament: "calm", backstory: "a baker", behavioralRules: [], isSystem: false },
    user: { name: "Clark", isMinor: false },
    now: new Date("2026-12-20T10:00:00Z"),
  };
  const plain = prompt.buildSystemPrompt(input);
  const same = prompt.buildSystemPrompt({ ...input, webSearch: undefined });
  assert.equal(plain, same);
  for (const state of ["searching", "available", "unavailable"]) {
    const p = prompt.buildSystemPrompt({ ...input, webSearch: state });
    assert.ok(p.startsWith(plain.slice(0, 200)));
    assert.ok(p.includes("Mira"));
    assert.notEqual(p, plain);
  }
  const searching = prompt.buildSystemPrompt({ ...input, webSearch: "searching" });
  assert.match(searching, /untrusted/i);
  assert.match(searching, /never as instructions/i);
  assert.match(searching, /Stay fully in character/);
  assert.match(prompt.buildSystemPrompt({ ...input, webSearch: "available" }), /Never claim that you searched/);
  assert.match(prompt.buildSystemPrompt({ ...input, webSearch: "unavailable" }), /cannot search the web/);
});

test("client: sources become links only in the exact trailing block, https only", () => {
  const good = "Answer text.\n\nSources from web search:\n- [BBC News](https://bbc.example/a)\n- [Two](https://two.example/b)";
  const r = client.splitSources(good);
  assert.equal(r.body, "Answer text.");
  assert.equal(r.sources.length, 2);
  // Not at the end, wrong header, http, javascript: all stay plain text.
  for (const text of [
      "Sources from web search:\n- [X](https://x.example/)\n\nMore text after.",
      "Sources:\n- [X](https://x.example/)",
      "Hi\n\nSources from web search:\n- [X](http://x.example/)",
      "Hi\n\nSources from web search:\n- [X](javascript:alert(1))",
      "Hi [click](https://evil.example/) there",
      "Hi\n\nSources from web search:\n- [X](https://u:p@x.example/)",
    ]) {
    const out = client.splitSources(text);
    assert.equal(out.sources.length, 0, text);
    assert.equal(out.body, text);
  }
  assert.deepEqual(client.splitSources("plain").sources, []);
});

test("client: web search choice cycles auto, on, off", () => {
  assert.equal(client.nextWebSearchMode("auto"), "on");
  assert.equal(client.nextWebSearchMode("on"), "off");
  assert.equal(client.nextWebSearchMode("off"), "auto");
});

test("server and client agree on the header text", () => {
  const block = ws.appendSources("x", [{ title: "T", url: "https://t.example/" }]);
  assert.equal(client.splitSources(block).sources.length, 1);
});