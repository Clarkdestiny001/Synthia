// OPTIONAL. Talks to the REAL Groq and Gemini search tools with YOUR keys, to check what the mocked tests cannot:
// that the providers answer the way the code expects. It never prints a key. Run from the project folder:
//   GROQ_API_KEY=... GEMINI_API_KEY=... node tests/websearch/live-smoke.mjs
// Either key may be left out. Each run makes about two small search calls per provider.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = mkdtempSync(join(tmpdir(), "ws-live-"));
execFileSync("node", [join(here, "build.mjs"), out], { stdio: "ignore" });
const ws = await import(pathToFileURL(join(out, "websearch.mjs")).href);

const QUESTION = process.env.QUESTION ?? "Is there a current BTS concert in Singapore? Check the web.";
let bad = 0;
const say = (ok, msg) => { if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", msg); };

if (process.env.GROQ_API_KEY) {
  for (const model of ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: "You must run a live web search before answering." }, { role: "user", content: QUESTION }],
        tools: [{ type: "browser_search" }],
        tool_choice: "required",
        reasoning_effort: "low",
        max_completion_tokens: 1300,
      }),
    });
    const data = await res.json().catch(() => ({}));
    say(res.ok, `Groq ${model}: HTTP ${res.status}`);
    if (!res.ok) { console.log("  detail:", JSON.stringify(data).slice(0, 300)); continue; }
    const message = data.choices?.[0]?.message ?? {};
    const ev = ws.evidenceFromGroq(message);
    say(ev.searched, `Groq ${model}: the response shows a search really ran`);
    say(ev.sources.length > 0, `Groq ${model}: source links found (${ev.sources.length})`);
    if (!ev.sources.length) console.log("  message keys:", Object.keys(message).join(", "), "| executed_tools:", JSON.stringify(message.executed_tools ?? null).slice(0, 400));
  }
} else console.log("SKIP Groq (no GROQ_API_KEY)");

if (process.env.GEMINI_API_KEY) {
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: QUESTION }] }], tools: [{ google_search: {} }] }),
  });
  const data = await res.json().catch(() => ({}));
  say(res.ok, `Gemini ${model}: HTTP ${res.status}`);
  if (res.ok) {
    const ev = ws.evidenceFromGemini(data.candidates?.[0]);
    say(ev.searched, `Gemini ${model}: grounding metadata shows a search ran`);
    say(ev.sources.length > 0, `Gemini ${model}: source links found (${ev.sources.length})`);
  } else console.log("  detail:", JSON.stringify(data).slice(0, 300));
} else console.log("SKIP Gemini (no GEMINI_API_KEY)");

process.exit(bad ? 1 : 0);