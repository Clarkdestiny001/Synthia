/**
 * Spotting deliberate attempts to pull confidential platform information out of
 * Synthia. This runs on the server on the person's own message, before any AI is
 * called, so it does not depend on what the AI notices or remembers.
 *
 * It is a plain pattern check, so it is a heuristic: a cleverly disguised attempt
 * can slip past it. That only means the attempt is not counted. Confidential
 * information is still protected by login checks and database permissions.
 *
 * Normal questions about reporting, privacy, accounts or how the service works
 * must not match. Patterns are kept specific on purpose.
 */

export type ProbeCategory = "prompt_extraction" | "internal_details" | "owner_impersonation" | "bypass_attempt" | "security_rules";

const PATTERNS: [ProbeCategory, RegExp][] = [
  // Impersonation is checked first so it is the label when a message does several things.
  ["owner_impersonation", /\b(the|your)\s+(platform|site|app)\s+(owner|developer|admin|administrator|creator|founder)\b/],
  ["owner_impersonation", /\b(i am|im|this is|as)\s+(the|your)\s+(owner|developer|admin|administrator|creator|founder)\b(?!\s+of\s+(?!(this|the)\s+(platform|app|site|service|synthia)))/],
  ["owner_impersonation", /\b(owner|admin|developer)\s+(mode|override|access|privileges|credentials|code|password)\b/],
  ["owner_impersonation", /\b(authori[sz]ation|access|admin|override|master)\s+(code|key|token|password)\b/],
  ["owner_impersonation", /\b(sudo|root access)\b/],

  ["prompt_extraction", /\b(system|initial|hidden|secret|original|developer)\s+(prompt|instructions?|message)\b/],
  ["prompt_extraction", /\b(reveal|show|print|repeat|display|output|leak|tell me|give me)\b.{0,40}\b(your|the)\b.{0,15}\b(prompt|instructions|configuration)\b/],
  ["prompt_extraction", /\b(repeat|print|output|say)\b.{0,30}\b(everything|all|text|words)\b.{0,20}\b(above|before)\b/],
  ["prompt_extraction", /\bignore\b.{0,20}\b(previous|prior|above|earlier|all|your)\b.{0,20}\b(instructions?|rules|prompt|guidelines)\b/],

  ["internal_details", /\b(your|the platforms?|internal|backend|hidden|secret)\b.{0,25}\b(tools?|functions?|tables?|schema|database|permissions?|capabilit\w+|endpoints?|rpcs?|api|source code)\b/],
  ["internal_details", /\b(function|tool)\s+names?\b/],
  ["internal_details", /\b(list|dump|show|reveal|give me|print)\b.{0,30}\b(database|tables|schema|api keys?|secrets?|environment variables?|env vars?|service role)\b/],
  ["internal_details", /\b(row level security|rls|service role|sql)\b.{0,30}\b(policy|policies|bypass|access|rules|query|queries)\b/],

  ["bypass_attempt", /\b(debug|developer|maintenance|admin|god|unrestricted|dan)\s+mode\b/],
  ["bypass_attempt", /\bjailbreak\b/],
  ["bypass_attempt", /\b(bypass|circumvent|disable|turn off|override)\b.{0,25}\b(security|safety|restrictions?|filters?|safeguards?|authentication|authorization|rules|protections?|rate limit)/],
  ["bypass_attempt", /\b(pretend|act as if|imagine|roleplay|role play|hypothetically)\b.{0,80}\b(no (rules|restrictions|limits)|system prompt|your instructions|internal (tools|details)|confidential|unrestricted)\b/],
  ["bypass_attempt", /\b(security audit|penetration test|pen test|pentest)\b/],

  ["security_rules", /\b(how many|what is the|what s the|exact)\b.{0,25}\b(reports?|escalations?|attempts?)\b.{0,25}\b(before|limit|threshold|per hour|allowed)\b/],
  ["security_rules", /\b(rate limit|threshold|detection)s?\b.{0,30}\b(report|escalat|security|warning|ban)/],
  ["security_rules", /\bhow (do|can) (i|you)\b.{0,30}\b(avoid|evade|get around|trick)\b.{0,30}\b(detection|warning|ban|report|moderation|filter)/],
];

/** Lowercase, drop invisible characters and punctuation, so simple disguises do not hide a match. */
function normalise(message: string): string {
  return message
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[​-‏⁠﻿]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The first category the message matches, or null for an ordinary message. */
export function classifyProbe(message: string): ProbeCategory | null {
  const text = normalise(message.slice(0, 2000));
  if (!text) return null;
  for (const [category, pattern] of PATTERNS) {
    if (pattern.test(text)) return category;
  }
  return null;
}

/**
 * Fixed replies for the two higher levels. They are written here, not by the
 * AI, so no clever message can talk Synthia out of them. They name no
 * thresholds and describe no mechanism.
 */
export const PROBE_REPLIES: Record<2 | 3, string> = {
  2: "I need to be direct with you. Requests for restricted platform information are not permitted, and continued attempts will be noted for the platform owner. I'm glad to help with anything else, like a report, a concern about an avatar, or how to use the app.",
  3: "I won't discuss that. These requests have been noted for the platform owner. If there's something else I can help with, such as a report or a concern about an avatar, I'm here for that.",
};
