// Shared rules for talking to AI providers: hard timeouts, what counts as a failure, when to retry, when to move on,
// and privacy-safe log lines. No provider is called from here and nothing here knows about a particular route.
//
// Files starting with an underscore are not routes on Vercel, so this folder is safe inside /api.
//
// Plain rules, in one place:
//   * Every call has a hard deadline that really aborts the request and always cleans up its timer.
//   * A failure is classified once (rate limit, server error, timeout, network, bad key, bad request, too large,
//     safety refusal, empty reply). The class decides what happens next.
//   * Bad keys, bad requests and safety refusals are never retried. A safety refusal is never sent to another model.
//   * A rate limit or server error gets at most one short same-model retry (only when the provider's own wait is
//     short), then a bounded move to the next model after a jittered pause. Nothing cascades instantly.
//   * One request has a budget: a hard ceiling on provider calls, failovers, total waiting and total time.
//   * A model that just returned 429 is skipped for the wait the provider asked for (capped), on this server
//     instance, so a burst of requests does not keep hammering it. This is per instance, not shared.
//   * Log lines carry labels, numbers and yes/no flags only. Never keys, prompts, replies or user details.

export type FailureClass =
  | "rate_limited"
  | "server_error"
  | "timeout"
  | "network"
  | "auth"
  | "invalid"
  | "too_large"
  | "not_found"
  | "safety"
  | "empty"
  | "aborted"
  | "other";

/** Failures that say something about capacity or the network, as opposed to this particular request. */
export function isTransient(cls: FailureClass): boolean {
  return cls === "rate_limited" || cls === "server_error" || cls === "timeout" || cls === "network";
}

/** Config problems (bad key, no billing, no access). Internally different from "busy", the user sees "unavailable". */
export function isConfigFailure(cls: FailureClass): boolean {
  return cls === "auth";
}

const SAFETY_WORDS = /content[_ -]?(filter|policy)|safety|blocked|prohibited/i;

/** Classifies an HTTP status. `detail` is only read for a pattern, never stored or logged. */
export function classifyStatus(status: number, detail = ""): FailureClass {
  if (status === 429) return "rate_limited";
  if (status === 408) return "timeout";
  if (status >= 500) return "server_error";
  if (status === 401 || status === 402 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 413) return "too_large";
  if (status === 400 || status === 422) return SAFETY_WORDS.test(detail) ? "safety" : "invalid";
  return "other";
}

// ---------------------------------------------------------------------------------------------------------------
// Waiting hints from the provider
// ---------------------------------------------------------------------------------------------------------------
const ONE_HOUR_MS = 3_600_000;

/** Retry-After as milliseconds. Accepts seconds (whole or decimal) or an HTTP date. Null when absent or unreadable. */
export function parseRetryAfter(value: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (/^\d+(\.\d+)?$/.test(text)) return Math.min(ONE_HOUR_MS, Math.round(Number(text) * 1000));
  const when = Date.parse(text);
  if (!Number.isFinite(when)) return null;
  return Math.min(ONE_HOUR_MS, Math.max(0, when - nowMs));
}

/** Gemini puts its wait inside the error body ("retryDelay": "30s"). Only the number is read. */
export function parseGeminiRetryDelay(detail: string): number | null {
  const match = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(detail);
  if (!match) return null;
  return Math.min(ONE_HOUR_MS, Math.round(Number(match[1]) * 1000));
}

/** The provider's own wait: the header first, then Gemini's body hint. */
export function retryHint(headers: Headers | null | undefined, detail = ""): number | null {
  const fromHeader = parseRetryAfter(headers ? headers.get("retry-after") : null);
  return fromHeader !== null ? fromHeader : parseGeminiRetryDelay(detail);
}

/** A random wait between two bounds. `rand` is replaceable so tests are exact. */
export function jitterMs(minMs: number, maxMs: number, rand: () => number = Math.random): number {
  return Math.round(minMs + (maxMs - minMs) * Math.min(1, Math.max(0, rand())));
}

// ---------------------------------------------------------------------------------------------------------------
// Hard deadlines
// ---------------------------------------------------------------------------------------------------------------
export class ProviderTimeoutError extends Error {
  constructor() {
    super("provider_timeout");
    this.name = "ProviderTimeoutError";
  }
}

/**
 * Runs `run` with a signal that aborts after `ms`, or sooner if `parent` aborts (the person left, or the request
 * ran out of budget). The timer and the listener on the parent are always removed. A deadline hit surfaces as
 * ProviderTimeoutError so it is never mistaken for a network failure. Keep body reading inside `run`, so a provider
 * that sends headers and then stalls is cut off too.
 */
export async function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1, ms));
  const onParent = () => controller.abort();
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener("abort", onParent, { once: true });
  }
  try {
    return await run(controller.signal);
  } catch (error) {
    if (timedOut) throw new ProviderTimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
    if (parent) parent.removeEventListener("abort", onParent);
  }
}

/** Timeout, aborted (the request is over), or a plain network failure. */
export function classifyThrown(error: unknown): FailureClass {
  const name = typeof error === "object" && error !== null ? (error as { name?: unknown }).name : null;
  if (name === "ProviderTimeoutError" || name === "TimeoutError") return "timeout";
  if (name === "AbortError") return "aborted";
  return "network";
}

// ---------------------------------------------------------------------------------------------------------------
// The budget for one request
// ---------------------------------------------------------------------------------------------------------------
export interface BudgetLimits {
  /** Hard ceiling on provider HTTP calls for this request, including adjustment retries inside one model. */
  maxCalls: number;
  /** How many times the request may move on to another model or provider after a failure. */
  maxFailovers: number;
  /** How many times one model may be asked again after a transient failure. */
  maxSameRetries: number;
  /** Total time the request may spend waiting between attempts. */
  maxSleepMs: number;
}

export const BUDGETS: Record<"chat" | "code" | "lookup" | "background" | "memory", BudgetLimits> = {
  chat: { maxCalls: 8, maxFailovers: 3, maxSameRetries: 1, maxSleepMs: 3000 },
  code: { maxCalls: 14, maxFailovers: 2, maxSameRetries: 1, maxSleepMs: 2000 },
  lookup: { maxCalls: 10, maxFailovers: 5, maxSameRetries: 0, maxSleepMs: 1500 },
  background: { maxCalls: 5, maxFailovers: 2, maxSameRetries: 0, maxSleepMs: 2000 },
  memory: { maxCalls: 3, maxFailovers: 1, maxSameRetries: 0, maxSleepMs: 1000 },
};

export interface RequestBudget {
  readonly feature: string;
  /** Aborts when the person leaves, or when the request is cancelled. Provider calls are linked to it. */
  readonly signal: AbortSignal;
  readonly deadlineAt: number | null;
  callsLeft: number;
  failoversLeft: number;
  sameRetriesLeft: number;
  sleepLeftMs: number;
  calls: number;
  failovers: number;
  providers: string[];
  startedAt: number;
  cancel(): void;
  dispose(): void;
}

export function createBudget(
  feature: string,
  limits: BudgetLimits,
  options: { deadlineAt?: number | null; parentSignal?: AbortSignal; now?: number } = {}
): RequestBudget {
  const controller = new AbortController();
  const parent = options.parentSignal;
  const onParent = () => controller.abort();
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener("abort", onParent, { once: true });
  }
  return {
    feature,
    signal: controller.signal,
    deadlineAt: options.deadlineAt ?? null,
    callsLeft: limits.maxCalls,
    failoversLeft: limits.maxFailovers,
    sameRetriesLeft: limits.maxSameRetries,
    sleepLeftMs: limits.maxSleepMs,
    calls: 0,
    failovers: 0,
    providers: [],
    startedAt: options.now ?? Date.now(),
    cancel: () => controller.abort(),
    dispose: () => {
      if (parent) parent.removeEventListener("abort", onParent);
    },
  };
}

export function timeLeftMs(budget: RequestBudget, now: number = Date.now()): number {
  return budget.deadlineAt === null ? Number.POSITIVE_INFINITY : budget.deadlineAt - now;
}

/** A call needs at least this much time left to be worth starting. */
const MIN_CALL_WINDOW_MS = 1200;

/**
 * Asks permission to make one provider call and records it. False when the request was cancelled, the call ceiling
 * is reached, or too little time is left to finish. The first call of a request is always allowed unless cancelled.
 */
export function beginCall(budget: RequestBudget, provider: string, now: number = Date.now()): boolean {
  if (budget.signal.aborted) return false;
  if (budget.callsLeft <= 0) return false;
  if (budget.calls > 0 && timeLeftMs(budget, now) < MIN_CALL_WINDOW_MS) return false;
  budget.callsLeft -= 1;
  budget.calls += 1;
  if (!budget.providers.includes(provider)) budget.providers.push(provider);
  return true;
}

/** The timeout for one call: what the feature wants, but never past the request's own deadline. */
export function callTimeoutMs(budget: RequestBudget, wantedMs: number, now: number = Date.now()): number {
  const left = timeLeftMs(budget, now);
  if (!Number.isFinite(left)) return wantedMs;
  return Math.max(1000, Math.min(wantedMs, left - 400));
}

// ---------------------------------------------------------------------------------------------------------------
// What to do after a failure
// ---------------------------------------------------------------------------------------------------------------
export interface RetryPlan {
  action: "retry_same" | "failover" | "stop";
  delayMs: number;
  /** For "stop": may another provider still be tried once? False for safety refusals and cancelled requests. */
  crossProvider: boolean;
  reason: string;
}

/** The longest provider wait worth honouring on the same model inside one chat request. */
export const MAX_SAME_MODEL_WAIT_MS = 2000;

/** Pure: decides, does not wait and does not change the budget. `rand` is replaceable for exact tests. */
export function planAfterFailure(
  cls: FailureClass,
  context: { retryAfterMs: number | null; budget: RequestBudget; rand?: () => number }
): RetryPlan {
  const rand = context.rand ?? Math.random;
  const { budget } = context;
  const hint = context.retryAfterMs;

  if (cls === "aborted") return { action: "stop", delayMs: 0, crossProvider: false, reason: "request_ended" };
  if (cls === "safety") return { action: "stop", delayMs: 0, crossProvider: false, reason: "safety_refusal_not_retried" };
  if (cls === "auth") return { action: "stop", delayMs: 0, crossProvider: true, reason: "provider_config_failure" };
  if (cls === "invalid" || cls === "too_large") return { action: "stop", delayMs: 0, crossProvider: true, reason: "request_rejected_not_retried" };
  if (cls === "not_found") return { action: "failover", delayMs: 0, crossProvider: true, reason: "model_missing" };

  if (cls === "rate_limited") {
    if (hint !== null && hint <= MAX_SAME_MODEL_WAIT_MS && budget.sameRetriesLeft > 0) {
      return { action: "retry_same", delayMs: hint + jitterMs(50, 250, rand), crossProvider: true, reason: "short_retry_after_honoured" };
    }
    const step = Math.min(3, budget.failovers);
    return { action: "failover", delayMs: Math.min(2000, jitterMs(250, 750, rand) * 2 ** step), crossProvider: true, reason: "rate_limited_move_on_after_pause" };
  }
  if (cls === "server_error" || cls === "network") {
    if (budget.sameRetriesLeft > 0) {
      const wait = hint !== null && hint <= MAX_SAME_MODEL_WAIT_MS ? hint + jitterMs(50, 250, rand) : jitterMs(400, 1000, rand);
      return { action: "retry_same", delayMs: wait, crossProvider: true, reason: "one_short_retry" };
    }
    const step = Math.min(3, budget.failovers);
    return { action: "failover", delayMs: Math.min(2000, jitterMs(250, 750, rand) * 2 ** step), crossProvider: true, reason: "move_on_after_pause" };
  }
  // A timeout already used up its time, and an empty reply is not a capacity problem: move on without waiting.
  return { action: "failover", delayMs: 0, crossProvider: true, reason: cls === "timeout" ? "timeout_move_on" : "no_usable_reply_move_on" };
}

/** Waits for `ms`, or less if the request is cancelled. Always removes its timer and listener. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (ms <= 0 || signal?.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Carries out a plan against the budget: spends the retry or failover allowance, waits (never longer than the
 * waiting allowance or the time left), and says whether the next attempt may go ahead.
 */
export async function commitPlan(plan: RetryPlan, budget: RequestBudget, now: number = Date.now()): Promise<boolean> {
  if (plan.action === "stop") return false;
  if (budget.signal.aborted) return false;
  if (plan.action === "retry_same") {
    if (budget.sameRetriesLeft <= 0) return false;
  } else if (plan.reason !== "model_missing") {
    if (budget.failoversLeft <= 0) return false;
  }
  const left = timeLeftMs(budget, now);
  let wait = Math.min(plan.delayMs, budget.sleepLeftMs);
  if (Number.isFinite(left)) wait = Math.min(wait, Math.max(0, left - MIN_CALL_WINDOW_MS - 400));
  if (Number.isFinite(left) && left - wait < MIN_CALL_WINDOW_MS + 400) return false;
  if (plan.action === "retry_same") budget.sameRetriesLeft -= 1;
  else if (plan.reason !== "model_missing") {
    budget.failoversLeft -= 1;
    budget.failovers += 1;
  }
  budget.sleepLeftMs -= wait;
  await sleep(wait, budget.signal);
  return !budget.signal.aborted;
}

// ---------------------------------------------------------------------------------------------------------------
// Skipping a model that just said "slow down" (this server instance only)
// ---------------------------------------------------------------------------------------------------------------
const MAX_COOLDOWN_MS = 120_000;
const DEFAULT_COOLDOWN_MS = 15_000;
const cooldowns = new Map<string, number>();

export function cooldownKey(provider: string, model: string): string {
  return `${provider}:${model}`;
}

export function startCooldown(key: string, hintMs: number | null, now: number = Date.now()): void {
  const ms = Math.min(MAX_COOLDOWN_MS, Math.max(1000, hintMs ?? DEFAULT_COOLDOWN_MS));
  cooldowns.set(key, now + ms);
  if (cooldowns.size > 200) {
    for (const [name, until] of cooldowns) if (until <= now) cooldowns.delete(name);
  }
}

export function cooldownLeftMs(key: string, now: number = Date.now()): number {
  const until = cooldowns.get(key);
  if (until === undefined) return 0;
  if (until <= now) {
    cooldowns.delete(key);
    return 0;
  }
  return until - now;
}

/** Only that same model answering clears its own cooldown. Another provider answering says nothing about it. */
export function clearCooldown(key: string): void {
  cooldowns.delete(key);
}

export function resetProviderStateForTests(): void {
  cooldowns.clear();
}

// ---------------------------------------------------------------------------------------------------------------
// Privacy-safe log lines
// ---------------------------------------------------------------------------------------------------------------
const SAFE_LABEL = /^[A-Za-z0-9_.:/-]{1,64}$/;

/** A short label or null. Anything else (free text, a key, a sentence) is dropped rather than logged. */
export function safeLabel(value: unknown): string | null {
  return typeof value === "string" && SAFE_LABEL.test(value) ? value : null;
}

function safeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

export interface AttemptLog {
  feature: string;
  provider: string;
  model: string;
  attempt: number;
  status: number | null;
  durationMs: number;
  outcome: "ok" | FailureClass;
  retryAfterMs?: number | null;
  next?: "retry_same" | "failover" | "stop" | "none";
  reason?: string | null;
}

/** One line per provider call. Labels and numbers only. */
export function logAttempt(entry: AttemptLog): void {
  const line = {
    feature: safeLabel(entry.feature),
    provider: safeLabel(entry.provider),
    model: safeLabel(entry.model),
    attempt: safeNumber(entry.attempt),
    status: safeNumber(entry.status),
    durationMs: safeNumber(entry.durationMs),
    outcome: safeLabel(entry.outcome),
    retryAfterMs: safeNumber(entry.retryAfterMs ?? null),
    next: safeLabel(entry.next ?? "none"),
    reason: safeLabel(entry.reason ?? null),
  };
  if (entry.outcome === "ok") console.log("[ai] attempt", line);
  else console.warn("[ai] attempt", line);
}

export interface DoneLog {
  feature: string;
  ok: boolean;
  budget: RequestBudget;
  finalProvider?: string | null;
  finalModel?: string | null;
  finalClass?: FailureClass | null;
  now?: number;
}

/** One line at the end of a request: did it work, and how much trying did it take. */
export function logDone(entry: DoneLog): void {
  const { budget } = entry;
  const line = {
    feature: safeLabel(entry.feature),
    ok: entry.ok,
    calls: budget.calls,
    failovers: budget.failovers,
    fallbackAttempted: budget.providers.length > 1 || budget.failovers > 0,
    providers: budget.providers.map((name) => safeLabel(name)).join(","),
    finalProvider: safeLabel(entry.finalProvider ?? null),
    finalModel: safeLabel(entry.finalModel ?? null),
    finalClass: safeLabel(entry.finalClass ?? null),
    totalMs: safeNumber((entry.now ?? Date.now()) - budget.startedAt),
    cancelled: budget.signal.aborted,
  };
  if (entry.ok) console.log("[ai] request_done", line);
  else console.warn("[ai] request_done", line);
}

/** Timeouts for the different kinds of work. Chat tiers are separate because a long answer needs longer to write. */
export const TIMEOUTS = {
  chat: { light: 10_000, standard: 15_000, deep: 20_000 },
  /** Whole ordinary chat request. Vercel's Edge runtime wants a first byte within 25 seconds. */
  chatDeadlineMs: 23_000,
  memory: 20_000,
  background: 25_000,
  voice: 25_000,
  image: 22_000,
  /** Checking a sign-in token. A slow sign-in service must not eat the whole first-byte window. */
  auth: 4_000,
  /** One database read or call on the way to a reply. */
  db: 6_000,
  /**
   * Routes that answer in one piece (image, voice headers) must send their first byte before Vercel's 25 second
   * limit, so the provider call is measured from the START of the request, not from after sign-in and policy checks.
   * A call that would start with less than minProviderMs left is not started at all.
   */
  firstByteMs: 23_000,
  minProviderMs: 6_000,
  /** Audio already on its way to the person may take longer than the first byte, but never forever. */
  voiceStreamMs: 60_000,
  /** The whole scheduler pass. The connection is kept alive, so this can be longer than 25 seconds. */
  schedulerRunMs: 120_000,
} as const;

export interface BoundedJson<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

/** One fetch whose deadline also covers reading the JSON body. Throws ProviderTimeoutError or the network error. */
export async function boundedFetchJson<T>(url: string, init: RequestInit, ms: number, parent?: AbortSignal): Promise<BoundedJson<T>> {
  return withDeadline(
    ms,
    async (signal) => {
      const response = await fetch(url, { ...init, signal });
      const data = (await response.json().catch(() => null)) as T | null;
      return { ok: response.ok, status: response.status, data };
    },
    parent
  );
}

export interface VerifiedUser {
  id: string;
  metadata: Record<string, unknown>;
}

/**
 * Asks Supabase who a sign-in token belongs to, with a hard deadline. Null for a missing, invalid or slow answer, so a
 * slow sign-in service reads as "not signed in" instead of holding the request until the platform ends it.
 */
export async function fetchAuthUser(supabaseUrl: string, anonKey: string, token: string, parent?: AbortSignal): Promise<VerifiedUser | null> {
  try {
    const result = await boundedFetchJson<{ id?: unknown; user_metadata?: unknown }>(
      `${supabaseUrl}/auth/v1/user`,
      { headers: { authorization: `Bearer ${token}`, apikey: anonKey } },
      TIMEOUTS.auth,
      parent
    );
    if (!result.ok || !result.data || typeof result.data.id !== "string") return null;
    const meta = result.data.user_metadata;
    return { id: result.data.id, metadata: typeof meta === "object" && meta !== null ? (meta as Record<string, unknown>) : {} };
  } catch {
    return null;
  }
}
