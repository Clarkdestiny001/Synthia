// Shared server gate for the age and country policy.
//
// The rules themselves live in the database (policy_core). This file only asks the database for the
// decision and turns it into an HTTP answer. It fails CLOSED: if the policy service cannot be reached,
// the request is refused, never waved through. While the database switch is "off" nothing is enforced.

import { fetchAuthUser } from "./providerCall";

declare const process: { env: Record<string, string | undefined> };

export interface PolicyResult {
  decision: string;
  allowed: boolean;
  tier: string;
  reason?: string;
  age_result?: string | null;
  mode: string;
  enforced: boolean;
  missing?: string[];
  capabilities: Record<string, boolean>;
  providers: string[];
}

export type GateOutcome =
  | { ok: true; policy: PolicyResult }
  | { ok: false; response: Response };

const TIMEOUT_MS = 4000;

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/** Two letter country the hosting platform saw for this request. Only a hint, never proof. */
export function detectCountry(req: Request): string | null {
  const raw = (req.headers.get("x-vercel-ip-country") ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(raw) ? raw : null;
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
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
    if (!response.ok) {
      console.error("[api/policy] rpc refused", { name, status: response.status });
      return null;
    }
    return (await response.json()) as T;
  } catch (error) {
    console.error("[api/policy] rpc failed", { name }, error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isPolicy(value: unknown): value is PolicyResult {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return typeof v.decision === "string" && typeof v.allowed === "boolean" && typeof v.enforced === "boolean";
}

/** Asks the database for this person's decision. Null means the policy service did not answer. */
export async function checkPolicy(req: Request, userId: string, context: string): Promise<PolicyResult | null> {
  const secret = process.env.SCHEDULER_SECRET ?? "";
  if (!secret) return null;
  const result = await rpc<unknown>("policy_check_server", {
    p_secret: secret,
    p_user: userId,
    p_detected: detectCountry(req),
    p_context: context,
  });
  return isPolicy(result) ? result : null;
}

/**
 * The same decision for a person who is not making a request, such as the scheduler writing a check-in. There is no
 * request to read a country from, so the database uses the country it already stored for this person.
 * Null means the policy service did not answer, and callers must treat that as "not allowed".
 */
export async function checkPolicyForUser(userId: string, context: string): Promise<PolicyResult | null> {
  const secret = process.env.SCHEDULER_SECRET ?? "";
  if (!secret) return null;
  const result = await rpc<unknown>("policy_check_server", { p_secret: secret, p_user: userId, p_detected: null, p_context: context });
  return isPolicy(result) ? result : null;
}

/** Which of the two language model providers may handle this person's data. Both false when there is no decision. */
export interface ProviderAccess {
  groq: boolean;
  gemini: boolean;
}

export function providerAccess(policy: PolicyResult | null): ProviderAccess {
  return { groq: providerPermitted(policy, "groq"), gemini: providerPermitted(policy, "gemini") };
}

/** True when this provider may handle this person's data under the current policy. */
export function providerPermitted(policy: PolicyResult | null, provider: string): boolean {
  if (!policy) return false;
  if (!policy.enforced) return true;
  return Array.isArray(policy.providers) && policy.providers.includes(provider);
}

/**
 * Gate for any route that spends AI quota or touches private data. Pass the capability the route needs.
 * Not enforced yet (switch off) means allowed. Enforced and unreachable means refused.
 */
export async function requireEligible(req: Request, userId: string, context: string, capability?: string): Promise<GateOutcome> {
  const policy = await checkPolicy(req, userId, context);
  if (!policy) {
    // A missing secret or a database error must not open the door once the policy is switched on.
    // While the migrations are not applied the rpc does not exist; the deploy order in the report avoids that.
    return { ok: false, response: jsonResponse({ error: "policy_unavailable" }, 503) };
  }
  if (!policy.enforced) return { ok: true, policy };
  if (!policy.allowed) {
    return {
      ok: false,
      response: jsonResponse({ error: "age_policy", decision: policy.decision, missing: policy.missing ?? [] }, 403),
    };
  }
  if (capability && policy.capabilities[capability] !== true) {
    return { ok: false, response: jsonResponse({ error: "age_policy", decision: "feature_restricted", capability }, 403) };
  }
  return { ok: true, policy };
}

/** Verifies the person's Supabase token and returns their user id, or null. */
export async function verifiedUserId(req: Request): Promise<string | null> {
  const url = process.env.VITE_SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const user = await fetchAuthUser(url, anon, match[1], req.signal);
  return user ? user.id : null;
}

/** Calls a server-only database function with the shared secret. Null on any failure. */
export async function serverRpc<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
  const secret = process.env.SCHEDULER_SECRET ?? "";
  if (!secret) return null;
  return rpc<T>(name, { p_secret: secret, ...args });
}
