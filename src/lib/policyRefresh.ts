import { parsePolicy, type PolicyState } from "./agePolicy";

/**
 * One background "am I still cleared?" check, with the recoveries that a phone needs:
 *  - the sign-in token is read fresh, because an app that was in the background for an hour holds an expired one;
 *  - a 401 renews the session once and tries again;
 *  - a dropped connection or a server hiccup gets one more try a moment later (a phone often has no network for the
 *    first second after the app comes back);
 *  - a sign-in whose account no longer exists is reported as "session_gone" so the app can sign out, instead of
 *    showing a retry button that can never work.
 * It only reports. It never decides that someone is allowed: that is still the server's answer, and "failed" is never
 * treated as permission by the caller.
 */
export type RefreshOutcome = { kind: "ok"; policy: PolicyState } | { kind: "failed" } | { kind: "session_gone" };

export interface RefreshDeps {
  getToken(): Promise<string | null>;
  renewSession(): Promise<{ token: string | null; gone: boolean }>;
  call(token: string): Promise<{ status: number; data: unknown }>;
  wait(ms: number): Promise<void>;
}

export async function refreshPolicyOnce(deps: RefreshDeps): Promise<RefreshOutcome> {
  let token = await deps.getToken();
  if (!token) return { kind: "failed" };
  let renewed = false;
  let tries = 0;
  while (tries < 2) {
    let result: { status: number; data: unknown } | null = null;
    try {
      result = await deps.call(token);
    } catch {
      result = null;
    }
    if (result && result.status === 200) {
      const parsed = parsePolicy(result.data);
      if (parsed) return { kind: "ok", policy: parsed };
    }
    if (result && result.status === 401 && !renewed) {
      renewed = true;
      const renewal = await deps.renewSession();
      if (renewal.gone) return { kind: "session_gone" };
      if (renewal.token) token = renewal.token;
      continue;
    }
    tries += 1;
    if (tries < 2) await deps.wait(1200);
  }
  return { kind: "failed" };
}
