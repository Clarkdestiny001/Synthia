import { useState } from "react";
import { supabase } from "../lib/supabase";

interface TestInfo {
  id: string;
  label: string;
  character: string;
  message: string;
  lookFor: string;
}

interface Candidate {
  id: string;
  listed: boolean;
}

interface RunResult {
  model: string;
  testId: string;
  ok: boolean;
  ms: number;
  tier ? : string;
  maxTokens ? : number;
  text ? : string;
  finishReason ? : string | null;
  cutOff ? : boolean;
  problem ? : string;
  completionTokens ? : number;
}

async function callDiagnose(body: unknown): Promise < { status: number;data: Record < string, unknown > | null } > {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const response = await fetch("/api/conversation-reply", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ diagnose: body }),
  });
  const json = (await response.json().catch(() => null)) as Record < string,
    unknown > | null;
  return { status: response.status, data: json };
}

function shortModel(id: string): string {
  return id.replace("openai/", "").replace("-versatile", "");
}

/**
 * Temporary model comparison (Stage 0). Runs the same fixed conversations on
 * each model so the quality, speed and reliability can be compared. Remove it
 * once a primary model has been chosen.
 */
export function ModelTestPanel() {
  const [candidates, setCandidates] = useState < Candidate[] | null > (null);
  const [tests, setTests] = useState < TestInfo[] > ([]);
  const [selected, setSelected] = useState < string[] > ([]);
  const [results, setResults] = useState < RunResult[] > ([]);
  const [status, setStatus] = useState < string | null > (null);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  
  async function check() {
    setStatus("Checking which models your Groq key can use...");
    const { status: code, data } = await callDiagnose({ list: true });
    if (code === 403) {
      setStatus('Model test is switched off. In Vercel add DIAGNOSTICS_ENABLED = true, redeploy, then try again.');
      return;
    }
    if (!data || code !== 200) {
      setStatus("Couldn't reach the test. Make sure you are signed in and the new files are deployed.");
      return;
    }
    const list = data.candidates as Candidate[];
    setCandidates(list);
    setTests(data.tests as TestInfo[]);
    setSelected(list.map((candidate) => candidate.id));
    setStatus(null);
  }
  
  async function run() {
    setRunning(true);
    setResults([]);
    setCopied(false);
    const total = selected.length * tests.length;
    let done = 0;
    for (const model of selected) {
      for (const test of tests) {
        setStatus(`Running ${done + 1} of ${total}: ${shortModel(model)}, ${test.label}`);
        try {
          const { data } = await callDiagnose({ model, testId: test.id });
          const usage = data?.usage as { completion_tokens ? : number } | null | undefined;
          setResults((current) => [
            ...current,
            {
              model,
              testId: test.id,
              ok: Boolean(data?.ok),
              ms: Number(data?.ms ?? 0),
              tier: data?.tier as string | undefined,
              maxTokens: data?.maxTokens as number | undefined,
              text: data?.text as string | undefined,
              finishReason: data?.finishReason as string | null | undefined,
              cutOff: data?.cutOff as boolean | undefined,
              problem: data?.problem as string | undefined,
              completionTokens: usage?.completion_tokens,
            },
          ]);
        } catch {
          setResults((current) => [...current, { model, testId: test.id, ok: false, ms: 0, problem: "request failed" }]);
        }
        done += 1;
      }
    }
    setRunning(false);
    setStatus("Finished.");
  }
  
  function summary(model: string) {
    const rows = results.filter((row) => row.model === model);
    if (rows.length === 0) return null;
    const good = rows.filter((row) => row.ok);
    const avg = good.length ? Math.round(good.reduce((sum, row) => sum + row.ms, 0) / good.length) : 0;
    return { total: rows.length, failed: rows.length - good.length, avg, cut: rows.filter((row) => row.cutOff).length };
  }
  
  function asText(): string {
    const lines: string[] = ["SYNTHIA MODEL TEST", ""];
    for (const candidate of candidates ?? []) {
      const s = summary(candidate.id);
      if (!s) continue;
      lines.push(`${candidate.id}: ${s.total - s.failed}/${s.total} ok, avg ${s.avg} ms, cut off ${s.cut}, listed by Groq: ${candidate.listed ? "yes" : "no"}`);
    }
    lines.push("");
    for (const test of tests) {
      lines.push(`TEST: ${test.label} [${test.character}]`, `User says: ${test.message}`, `Good reply: ${test.lookFor}`);
      for (const row of results.filter((r) => r.testId === test.id)) {
        lines.push(
          `- ${shortModel(row.model)} (${row.ms} ms, tier ${row.tier ?? "?"}, ${row.completionTokens ?? "?"} tokens, ${row.finishReason ?? "?"}): ${row.ok ? row.text : `FAILED ${row.problem}`}`
        );
      }
      lines.push("");
    }
    return lines.join("\n");
  }
  
  async function copy() {
    const text = asText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setStatus("Couldn't copy automatically. Press and hold the results below to select them.");
    }
  }
  
  return (
    <div className="flex flex-col gap-4">
      <p className="text-caption text-text-secondary">
        Temporary page. It runs the same {tests.length || 13} fixed conversations on each model so you can compare quality, speed and reliability.
      </p>

      {!candidates && (
        <button type="button" onClick={() => void check()} className="rounded-full bg-accent-strong px-5 py-3 text-body font-semibold text-white active:scale-[0.98]">
          Check models
        </button>
      )}

      {candidates && (
        <div className="flex flex-col gap-2 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-3">
          {candidates.map((candidate) => (
            <label key={candidate.id} className="flex items-center gap-3 py-1 text-body text-text-primary">
              <input
                type="checkbox"
                checked={selected.includes(candidate.id)}
                disabled={running}
                onChange={(event) =>
                  setSelected((current) =>
                    event.target.checked ? [...current, candidate.id] : current.filter((id) => id !== candidate.id)
                  )
                }
              />
              <span className="flex-1">{candidate.id}</span>
              <span className={`text-[0.75rem] ${candidate.listed ? "text-text-tertiary" : "text-coral"}`}>
                {candidate.listed ? "available" : "not listed"}
              </span>
            </label>
          ))}
          <button
            type="button"
            disabled={running || selected.length === 0}
            onClick={() => void run()}
            className="mt-1 rounded-full bg-accent-strong px-5 py-3 text-body font-semibold text-white disabled:opacity-40 active:scale-[0.98]"
          >
            {running ? "Running..." : "Run tests"}
          </button>
        </div>
      )}

      {status && <p className="text-caption text-text-secondary">{status}</p>}

      {results.length > 0 && (
        <>
          <div className="flex flex-col gap-1 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-3 text-caption text-text-primary">
            {(candidates ?? []).map((candidate) => {
              const s = summary(candidate.id);
              if (!s) return null;
              return (
                <p key={candidate.id}>
                  <strong>{shortModel(candidate.id)}</strong>: {s.total - s.failed}/{s.total} ok, avg {s.avg} ms, cut off {s.cut}
                </p>
              );
            })}
          </div>
          <button type="button" onClick={() => void copy()} className="rounded-full border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-5 py-3 text-body font-semibold text-text-primary active:scale-[0.98]">
            {copied ? "Copied" : "Copy all results"}
          </button>
          <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-3 text-[0.75rem] leading-snug text-text-secondary">
            {asText()}
          </pre>
        </>
      )}
    </div>
  );
}