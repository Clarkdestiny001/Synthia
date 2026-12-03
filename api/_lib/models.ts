// Model settings live here, in one place, instead of being scattered through
// the request handler. Files starting with an underscore are not routes on
// Vercel, so this folder is safe inside /api.

/** How much thinking and writing a message needs. Picked per message. */
export type Tier = "light" | "standard" | "deep";

export interface ModelProfile {
  /** Reasoning models spend part of their token budget thinking. */
  reasoning: boolean;
  temperature: number;
  /** Max tokens for the reply (for reasoning models this includes thinking). */
  maxTokens: Record<Tier, number>;
  /** Only sent to models that support it (gpt-oss on Groq). */
  reasoningEffort?: Record<Tier, "low" | "medium" | "high">;
}

const CHAT_PROFILE: ModelProfile = {
  reasoning: false,
  temperature: 0.75,
  maxTokens: { light: 220, standard: 650, deep: 1400 },
};

const REASONING_PROFILE: ModelProfile = {
  reasoning: true,
  temperature: 0.7,
  maxTokens: { light: 700, standard: 1300, deep: 2600 },
  reasoningEffort: { light: "low", standard: "low", deep: "medium" },
};

export function profileFor(model: string): ModelProfile {
  const lower = model.toLowerCase();
  if (lower.includes("gpt-oss") || lower.includes("qwen")) return REASONING_PROFILE;
  return CHAT_PROFILE;
}

export function supportsReasoningEffort(model: string): boolean {
  return model.toLowerCase().includes("gpt-oss");
}

/** Models compared in the model test. The first one that works is used. */
export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
// If Groq says an account has no access to a model, the next one is tried,
// so one missing model never breaks the chat. This is the existing chain.
export const GROQ_FALLBACK_MODELS = ["openai/gpt-oss-120b", "llama-3.1-8b-instant", "openai/gpt-oss-20b"];

/** The three models Clark asked to compare. */
export const CANDIDATE_MODELS = ["openai/gpt-oss-20b", "llama-3.3-70b-versatile", "openai/gpt-oss-120b"];

// History sent to the model: the newest messages only, within a size limit.
export const HISTORY_MAX_MESSAGES = 30;
export const HISTORY_MAX_CHARS = 12000;
