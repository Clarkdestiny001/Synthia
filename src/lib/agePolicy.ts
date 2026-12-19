/**
 * Client side of the age and country policy. The rules live in the database and are enforced on the server; this file
 * only asks for the decision and shows it. Nothing here decides whether someone may use Synthia.
 */

/** Versions the person accepts. They must match policy_settings in the database or the server asks again. */
export const TERMS_VERSION = "1";
export const PRIVACY_VERSION = "1";

export interface PolicyState {
  decision: string;
  allowed: boolean;
  enforced: boolean;
  tier: string;
  missing: string[];
}

export type PolicyKind = "ready" | "form" | "age" | "region" | "review" | "unavailable";

/** Which screen a decision needs. Only used once the server says the policy is being enforced. */
export function policyKind(policy: PolicyState | null): PolicyKind {
  if (!policy) return "unavailable";
  if (!policy.enforced || policy.allowed) return "ready";
  switch (policy.decision) {
    case "needs_dob":
    case "needs_country":
    case "needs_terms":
      return "form";
    case "blocked_age":
      return "age";
    case "under_review":
    case "needs_country_review":
    case "needs_assurance":
      return "review";
    default:
      return "region";
  }
}

export function parsePolicy(value: unknown): PolicyState | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.decision !== "string") return null;
  return {
    decision: v.decision,
    allowed: v.allowed === true,
    enforced: v.enforced === true,
    tier: typeof v.tier === "string" ? v.tier : "none",
    missing: Array.isArray(v.missing) ? v.missing.filter((m): m is string => typeof m === "string") : [],
  };
}

/** True for a real calendar date between 1900 and today (the server checks again, this is only for a quick message). */
export function isPlausibleDob(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return false;
  return y >= 1900 && date.getTime() <= Date.now() + 24 * 3600 * 1000;
}

export type PrecheckResult = "ok" | "age" | "region" | "review" | "unavailable";

/** Asks the server whether this date of birth and country can register. Nothing is stored about the person. */
export async function precheckRegistration(dob: string, country: string): Promise<PrecheckResult> {
  try {
    const response = await fetch("/api/policy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "precheck", dob, country }),
    });
    if (!response.ok) return "unavailable";
    const data = (await response.json()) as { decision?: unknown; enforced?: unknown };
    if (data.enforced !== true) return "ok";
    switch (data.decision) {
      case "allow":
      case "allow_restricted":
        return "ok";
      case "blocked_age":
        return "age";
      case "needs_country_review":
      case "needs_assurance":
        return "review";
      default:
        return "region";
    }
  } catch {
    return "unavailable";
  }
}

export async function callPolicyApi(action: "check" | "submit", token: string, body: Record<string, unknown> = {}): Promise<{ status: number; data: unknown }> {
  const response = await fetch("/api/policy", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...body }),
  });
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
}
