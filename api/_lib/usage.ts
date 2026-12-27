// Usage recording for the billing system. SHADOW MODE ONLY for now: this counts use, it never limits anyone.
//
// Rules this file follows:
//  * It can never break or slow down a reply. Every failure is swallowed, every call has a short timeout, and it is
//    started without waiting for it.
//  * It does nothing at all unless BILLING_SECRET is set. While the billing mode in the database is "off" the
//    database function answers "not tracked" and records nothing.
//  * It sends only a person's id, a feature name, a number and a random key. Never a message, a prompt or any text.
//  * The database decides whether anything is recorded. This code does not enforce a limit. Enforcing needs a
//    separate, reviewed step: reserve first, refuse on "allowance_exceeded", release on failure.

declare const process: { env: Record<string, string | undefined> };

export type UsageFeature = "chat" | "voice" | "web_search";

const TIMEOUT_MS = 1500;

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const url = process.env.VITE_SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: anon, authorization: `Bearer ${anon}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Counts one use of a feature. Resolves to true when the database tracked it. Never throws. */
export async function recordUsage(userId: string, feature: UsageFeature, units: number): Promise<boolean> {
  try {
    const secret = process.env.BILLING_SECRET ?? "";
    if (!secret || !userId) return false;
    const whole = Math.floor(units);
    if (!Number.isFinite(whole) || whole < 1 || whole > 1_000_000) return false;
    const key = `${feature}:${crypto.randomUUID()}`;
    const reserved = await call("usage_reserve", { p_secret: secret, p_user: userId, p_feature: feature, p_units: whole, p_key: key });
    if (!reserved || reserved.ok !== true || reserved.tracked !== true || typeof reserved.operation_id !== "string") return false;
    const settled = await call("usage_settle", { p_secret: secret, p_operation: reserved.operation_id, p_actual_units: whole });
    return Boolean(settled && settled.ok === true);
  } catch {
    return false;
  }
}

/** Starts recording and does not wait for it. A failure is invisible to the person. */
export function trackUsage(userId: string, feature: UsageFeature, units: number): void {
  void recordUsage(userId, feature, units).catch(() => undefined);
}
