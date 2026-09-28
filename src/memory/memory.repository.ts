import { supabase } from "../lib/supabase";
import type { Memory, MemoryInput, MemoryType } from "./memory.model";

interface MemoryRow {
  id: string;
  user_id: string;
  character_id: string;
  content: string;
  memory_type: MemoryType;
  importance: number;
  confidence: number;
  created_at: string;
  updated_at: string;
}

function toMemory(row: MemoryRow): Memory {
  return {
    id: row.id,
    userId: row.user_id,
    characterId: row.character_id,
    content: row.content,
    memoryType: row.memory_type,
    importance: row.importance,
    confidence: row.confidence,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRow(input: Partial<MemoryInput>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (input.content !== undefined) row.content = input.content;
  if (input.memoryType !== undefined) row.memory_type = input.memoryType;
  if (input.importance !== undefined) row.importance = input.importance;
  if (input.confidence !== undefined) row.confidence = input.confidence;
  return row;
}

const TABLE = "memories";

/**
 * The only file that talks to Supabase for memories. Persistence and
 * retrieval only — deciding *which* memories matter, or whether a new one is
 * a duplicate, is memory.service.ts's job. RLS on `memories` is the actual
 * security boundary: every query here only ever sees the caller's own rows.
 */
export const memoryRepository = {
  async createMemory(userId: string, characterId: string, input: MemoryInput): Promise<Memory> {
    const { data, error } = await supabase
      .from(TABLE)
      .insert({ user_id: userId, character_id: characterId, ...toRow(input) })
      .select()
      .single();
    if (error) throw error;
    return toMemory(data as MemoryRow);
  },

  /** Every memory this user has with this character. */
  async listMemories(userId: string, characterId: string): Promise<Memory[]> {
    const { data, error } = await supabase
      .from(TABLE)
      .select()
      .eq("user_id", userId)
      .eq("character_id", characterId)
      .order("importance", { ascending: false })
      .order("updated_at", { ascending: false });
    if (error) throw error;
    return ((data as MemoryRow[] | null) ?? []).map(toMemory);
  },

  /** The path for revising a memory that's gone stale rather than piling up a contradicting one. */
  async updateMemory(id: string, input: Partial<MemoryInput>): Promise<Memory> {
    const { data, error } = await supabase.from(TABLE).update(toRow(input)).eq("id", id).select().single();
    if (error) throw error;
    return toMemory(data as MemoryRow);
  },

  async deleteMemory(id: string): Promise<void> {
    const { error } = await supabase.from(TABLE).delete().eq("id", id);
    if (error) throw error;
  },
};
