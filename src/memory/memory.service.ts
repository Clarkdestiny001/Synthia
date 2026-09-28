import { memoryRepository } from "./memory.repository";
import type { Memory, MemoryInput, MemoryType } from "./memory.model";

// Memory Service → Memory Repository → Supabase. Like character.service.ts,
// this file never imports the Supabase client directly, and never imports an
// LLM SDK — where candidate memories *come from* is a provider concern
// (see memory-extractor.interface.ts), not this layer's.

const VALID_TYPES: MemoryType[] = ["fact", "preference", "event", "relationship", "other"];

/** How many memories get folded into a single reply's context. */
const DEFAULT_RELEVANT_LIMIT = 8;

/** Extraction below this confidence is treated as "not sure enough to remember". */
const MIN_CONFIDENCE_TO_STORE = 0.5;

/** A hard ceiling per extraction pass so a runaway extractor can't flood the table. */
const MAX_MEMORIES_PER_PASS = 5;

/** Lowercase, strip punctuation, collapse whitespace — for duplicate comparison only, never stored. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isDuplicate(candidateNormalized: string, existingNormalized: string[]): boolean {
  return existingNormalized.some(
    (existing) =>
      existing === candidateNormalized ||
      existing.includes(candidateNormalized) ||
      candidateNormalized.includes(existing)
  );
}

/** Clamp/validate untrusted extractor output into something safe to persist. */
function sanitize(candidate: MemoryInput): MemoryInput | null {
  const content = typeof candidate.content === "string" ? candidate.content.trim() : "";
  if (!content) return null;

  const memoryType = VALID_TYPES.includes(candidate.memoryType) ? candidate.memoryType : "other";
  const importance = Math.min(5, Math.max(1, Math.round(Number(candidate.importance) || 3)));
  const confidenceRaw = Number(candidate.confidence);
  const confidence = Number.isFinite(confidenceRaw) ? Math.min(1, Math.max(0, confidenceRaw)) : 0.5;

  return { content, memoryType, importance, confidence };
}

/**
 * The memories worth folding into this character's context for the next
 * reply. v1 relevance is deliberately simple — the repository already
 * returns memories ordered by importance then recency, so this just applies
 * a confidence floor and a cap. Swapping in smarter selection later (e.g.
 * embeddings against the user's latest message) only changes this function;
 * callers don't need to know how "relevant" gets decided.
 */
export async function getRelevantMemories(
  userId: string,
  characterId: string,
  limit: number = DEFAULT_RELEVANT_LIMIT
): Promise<Memory[]> {
  const all = await memoryRepository.listMemories(userId, characterId);
  return all.filter((memory) => memory.confidence >= MIN_CONFIDENCE_TO_STORE).slice(0, limit);
}

/**
 * Persists candidate memories from an extraction pass. Never stores
 * anything empty, low-confidence, or a duplicate/near-duplicate of a memory
 * that already exists for this user+character (or of another candidate in
 * the same batch). One failed insert doesn't stop the rest.
 *
 * v1 duplicate detection is a normalised-text comparison, not semantic —
 * "likes cats" vs. "is a cat lover" would both be stored. That's a known
 * limitation, not an oversight; a smarter comparison only needs to change
 * `isDuplicate`.
 */
export async function recordMemoriesFromTurn(
  userId: string,
  characterId: string,
  candidates: MemoryInput[]
): Promise<Memory[]> {
  if (candidates.length === 0) return [];

  const existing = await memoryRepository.listMemories(userId, characterId);
  const seen = existing.map((memory) => normalize(memory.content));

  const saved: Memory[] = [];

  for (const raw of candidates.slice(0, MAX_MEMORIES_PER_PASS)) {
    const candidate = sanitize(raw);
    if (!candidate || candidate.confidence < MIN_CONFIDENCE_TO_STORE) continue;

    const normalized = normalize(candidate.content);
    if (!normalized || isDuplicate(normalized, seen)) continue;

    try {
      const memory = await memoryRepository.createMemory(userId, characterId, candidate);
      saved.push(memory);
      seen.push(normalized);
    } catch {
      // One bad insert shouldn't sink the rest of the batch.
      continue;
    }
  }

  return saved;
}

/** The path for revising a memory that's gone stale, rather than piling up a contradicting one. */
export async function updateMemory(id: string, input: Partial<MemoryInput>): Promise<Memory> {
  return memoryRepository.updateMemory(id, input);
}

export async function deleteMemory(id: string): Promise<void> {
  return memoryRepository.deleteMemory(id);
}
