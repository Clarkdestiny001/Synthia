import { supabase } from "../lib/supabase";

/**
 * Tells the server a chat has new messages worth learning from. Fire and forget: it never delays, blocks or
 * breaks the conversation, and failures are silent. The server decides what to keep (and does nothing at all
 * while memory is paused). The server also decides how often it is worth looking, so this only paces the calls:
 * after every third exchange, straight away when the person says "remember", after a quiet minute and a half,
 * and when the page is hidden or closed.
 */
const IDLE_MS = 90_000;
const EVERY = 3;
const CUE = /\b(?:remember|don'?t forget|keep in mind|make a note|note that|save (?:that|this)|never forget)\b/i;

const counters = new Map < string,
  number > ();
const waiting = new Set < string > ();
let idleTimer: ReturnType < typeof setTimeout > | null = null;

async function callLearn(sessionId: string, final: boolean, keepalive = false): Promise < void > {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch("/api/memory", {
      method: "POST",
      keepalive,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: "learn", sessionId, final }),
    });
  } catch {
    // Best effort. A missed pass is picked up by the next one, because the server remembers how far it got.
  }
}

function flush(keepalive: boolean): void {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  for (const sessionId of waiting) void callLearn(sessionId, true, keepalive);
  waiting.clear();
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });
  window.addEventListener("pagehide", () => flush(true));
}

/** Called after a reply was saved. */
export function noteExchange(sessionId: string, userText: string): void {
  const count = (counters.get(sessionId) ?? 0) + 1;
  waiting.add(sessionId);
  if (CUE.test(userText) || count >= EVERY) {
    counters.set(sessionId, 0);
    waiting.delete(sessionId);
    void callLearn(sessionId, false);
  } else {
    counters.set(sessionId, count);
  }
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => flush(false), IDLE_MS);
}