/**
 * Provider-neutral contract for the AI that writes character replies. This
 * file must never import a provider SDK (Gemini, Groq, OpenAI, Anthropic, or
 * otherwise). conversation.engine.ts depends on this interface, not on any
 * concrete provider.
 *
 * The browser does NOT send a prompt. It only says which chat and which saved
 * message to answer. The server builds the prompt itself, so it cannot be
 * faked from the browser.
 */
export interface LLMProvider {
  generateReply(input: {
    sessionId: string;
    /** The saved user message being answered. */
    userMessageId: string;
    /** The person's time zone, so "what time is it" gets the right answer. */
    timeZone?: string;
    /** The person's web search choice. The server decides whether a search actually runs. */
    webSearch?: "auto" | "on" | "off";
  }): Promise<{ text: string }>;
}
