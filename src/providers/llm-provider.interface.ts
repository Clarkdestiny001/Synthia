/**
 * Provider-neutral contract for a future LLM integration. No implementation
 * lives here, and this file must never import a provider SDK (Gemini,
 * OpenAI, Anthropic, or otherwise) — conversation.engine.ts depends on this
 * interface, not on any concrete provider.
 */
export interface LLMProvider {
  generateReply(input: {
    systemPrompt: string;
    history: {
      role: "user" | "assistant";
      content: string;
    }[];
    userMessage: string;
  }): Promise<{ text: string }>;
}
