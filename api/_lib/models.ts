// Model settings live here, in one place, instead of being scattered through
// the request handler. Files starting with an underscore are not routes on
// Vercel, so this folder is safe inside /api.

/** How much thinking and writing a message needs. Picked per message. */
export type Tier = "light" | "standard" | "deep" | "code";

export interface ModelProfile {
  /** Reasoning models spend part of their token budget thinking. */
  reasoning: boolean;
  temperature: number;
  /** Max tokens for the reply (for reasoning models this includes thinking). */
  maxTokens: Record<Tier, number>;
  /** Only sent to models that support it (gpt-oss on Groq). */
  reasoningEffort?: Record<Tier, "low" | "medium" | "high">;
}

// The "code" tier is for requests that need a long deliverable: a whole file, page or site.
// Reasoning models spend part of max_completion_tokens thinking, and that thinking is counted in the
// same budget, so their cap is set above the visible target. Targets: about 10,000 visible tokens on
// the reasoning models (12,000 minus up to 2,000 for thinking) and about 8,000 on the plain chat model,
// which does not think. Groq allows far more (65,536 on the gpt-oss models).
// The other tiers are unchanged.
const CHAT_PROFILE: ModelProfile = {
  reasoning: false,
  temperature: 0.75,
  maxTokens: { light: 220, standard: 650, deep: 1400, code: 8000 },
};

const REASONING_PROFILE: ModelProfile = {
  reasoning: true,
  temperature: 0.7,
  maxTokens: { light: 700, standard: 1300, deep: 2600, code: 12000 },
  reasoningEffort: { light: "low", standard: "low", deep: "medium", code: "medium" },
};

export function profileFor(model: string): ModelProfile {
  const lower = model.toLowerCase();
  if (lower.includes("gpt-oss") || lower.includes("qwen")) return REASONING_PROFILE;
  return CHAT_PROFILE;
}

export function supportsReasoningEffort(model: string): boolean {
  return model.toLowerCase().includes("gpt-oss");
}

/** The main Groq model. The fallbacks below are tried if it is busy or missing. */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
// If Groq says an account has no access to a model, the next one is tried,
// so one missing model never breaks the chat. This is the existing chain.
// llama-3.1-8b-instant was shut down by Groq on 16 Aug 2026 (its replacement is gpt-oss-20b), so it is no longer in the chain.
export const GROQ_FALLBACK_MODELS = ["openai/gpt-oss-20b"];

/** Retry ceiling when a reply ran out of budget while thinking. Ordinary chat keeps its old limit. */
export function retryCeiling(tier: Tier): number {
  return tier === "code" ? 16000 : 6000;
}

// History sent to the model: the newest messages only, within a size limit.
export const HISTORY_MAX_MESSAGES = 30;
export const HISTORY_MAX_CHARS = 12000;
