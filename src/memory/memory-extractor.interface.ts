import type { MemoryInput } from "./memory.model";

/**
 * Provider-neutral contract for pulling durable, worth-remembering facts out
 * of a stretch of conversation. Gemini is the first implementation
 * (geminiMemoryExtractor.ts), but conversation.engine.ts depends only on
 * this interface — swapping providers, or a purely local heuristic, means
 * writing a new implementation, not touching the engine.
 *
 * Implementations must only return information explicitly stated in (or
 * reliably derivable from) the messages given. Returning an empty array is
 * the expected, common outcome — most conversation isn't worth remembering.
 */
export interface MemoryExtractor {
  extract(input: {
    characterName: string;
    /** The recent stretch of conversation to look at, oldest first. */
    messages: { role: "user" | "character"; content: string }[];
    /** Memories already stored, so the extractor can avoid restating them. */
    existingMemories: string[];
  }): Promise<MemoryInput[]>;
}
