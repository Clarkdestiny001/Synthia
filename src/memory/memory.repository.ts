import { supabase } from "../lib/supabase";
import type {
  ConversationNote,
  ImportCandidate,
  Memory,
  MemoryCharacter,
  MemoryKind,
  MemorySource,
  MemoryShare,
  NewMemory,
} from "./memory.model";

interface MemoryRow {
  id: string;
  user_id: string;
  character_id: string;
  content: string;
  kind: MemoryKind;
  importance: number;
  confidence: number;
  mention_count: number;
  source: MemorySource;
  last_confirmed_at: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

function toMemory(row: MemoryRow): Memory {
  return {
    id: row.id,
    userId: row.user_id,
    characterId: row.character_id,
    content: row.content,
    kind: row.kind,
    importance: row.importance,
    confidence: row.confidence,
    mentionCount: row.mention_count,
    source: row.source,
    lastConfirmedAt: row.last_confirmed_at,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The message shown when the database refuses to add a memory for a known reason. */
export function describeMemoryError(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String((error as { message: unknown }).message) : "";
  if (text.includes("memory_paused")) return "Memory is paused. Turn it back on to save new memories.";
  if (text.includes("memory_full")) return "This character has reached its memory limit. Delete a few memories first.";
  return "That didn't work. Please try again.";
}

/**
 * The only file that reads or writes memory tables. Row level security in the database is the security
 * boundary: every query here only ever sees the signed-in person's own rows. Which character may USE a memory
 * in a conversation is decided on the server (memory_retrieve), not here.
 */
export const memoryRepository = {
  async listMemories(): Promise<Memory[]> {
    const { data, error } = await supabase
      .from("character_memories")
      .select()
      .order("importance", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(1000);
    if (error) throw error;
    return ((data as MemoryRow[] | null) ?? []).map(toMemory);
  },

  async updateMemory(id: string, patch: { content?: string; kind?: MemoryKind; importance?: number }): Promise<Memory> {
    const row: Record<string, unknown> = { last_confirmed_at: new Date().toISOString() };
    if (patch.content !== undefined) row.content = patch.content;
    if (patch.kind !== undefined) row.kind = patch.kind;
    if (patch.importance !== undefined) row.importance = patch.importance;
    const { data, error } = await supabase.from("character_memories").update(row).eq("id", id).select().single();
    if (error) throw error;
    return toMemory(data as MemoryRow);
  },

  /** Deleting a memory also deletes every share of it (cascade), so no character can reach it afterwards. */
  async deleteMemory(id: string): Promise<void> {
    const { error } = await supabase.from("character_memories").delete().eq("id", id);
    if (error) throw error;
  },

  async addMemories(userId: string, items: NewMemory[]): Promise<number> {
    if (items.length === 0) return 0;
    let saved = 0;
    // One at a time so the database's pause and limit rules apply to each, and one bad row does not hide the cause.
    for (const item of items) {
      const { error } = await supabase.from("character_memories").insert({
        user_id: userId,
        character_id: item.characterId,
        content: item.content,
        kind: item.kind,
        importance: item.importance,
        confidence: 1,
        source: item.source,
      });
      if (error) {
        if (saved === 0) throw error;
        break;
      }
      saved += 1;
    }
    return saved;
  },

  // -- sharing -------------------------------------------------------------
  async listShares(): Promise<MemoryShare[]> {
    const { data, error } = await supabase.from("memory_shares").select("memory_id, recipient_character_id");
    if (error) throw error;
    return ((data as { memory_id: string; recipient_character_id: string }[] | null) ?? []).map((row) => ({
      memoryId: row.memory_id,
      recipientCharacterId: row.recipient_character_id,
    }));
  },

  async share(userId: string, memoryId: string, recipientIds: string[]): Promise<void> {
    if (recipientIds.length === 0) return;
    const { error } = await supabase
      .from("memory_shares")
      .upsert(
        recipientIds.map((recipient) => ({ memory_id: memoryId, recipient_character_id: recipient, user_id: userId })),
        { onConflict: "memory_id,recipient_character_id", ignoreDuplicates: true }
      );
    if (error) throw error;
  },

  /** Takes access away. Effective on the receiving character's very next message. */
  async revoke(memoryId: string, recipientId: string): Promise<void> {
    const { error } = await supabase.from("memory_shares").delete().eq("memory_id", memoryId).eq("recipient_character_id", recipientId);
    if (error) throw error;
  },

  // -- settings ------------------------------------------------------------
  async isPaused(): Promise<boolean> {
    const { data, error } = await supabase.from("memory_settings").select("collection_paused").maybeSingle();
    if (error) throw error;
    return Boolean((data as { collection_paused?: boolean } | null)?.collection_paused);
  },

  async setPaused(userId: string, paused: boolean): Promise<void> {
    const { error } = await supabase
      .from("memory_settings")
      .upsert({ user_id: userId, collection_paused: paused, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw error;
  },

  // -- characters and chat notes ------------------------------------------
  /** Characters the person has chatted with, plus the system assistant, for owner names and sharing. */
  async listCharacters(): Promise<MemoryCharacter[]> {
    const [chatted, system] = await Promise.all([
      supabase.from("sessions").select("characters!inner(id, name, avatar_url, is_system)").limit(200),
      supabase.from("characters").select("id, name, avatar_url, is_system").eq("is_system", true),
    ]);
    if (chatted.error) throw chatted.error;
    type Row = { id: string; name: string; avatar_url: string | null; is_system: boolean };
    const rows: Row[] = [];
    for (const item of (chatted.data as unknown as { characters: Row | Row[] }[] | null) ?? []) {
      const value = item.characters;
      if (Array.isArray(value)) rows.push(...value);
      else if (value) rows.push(value);
    }
    for (const row of (system.data as Row[] | null) ?? []) rows.push(row);

    const byId = new Map<string, MemoryCharacter>();
    for (const row of rows) {
      if (!byId.has(row.id)) byId.set(row.id, { id: row.id, name: row.name, avatarUrl: row.avatar_url, isSystem: row.is_system });
    }
    return Array.from(byId.values());
  },

  async listNotes(): Promise<ConversationNote[]> {
    const { data, error } = await supabase
      .from("conversation_summaries")
      .select("session_id, character_id, summary, open_threads, updated_at")
      .neq("summary", "")
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return (
      (data as { session_id: string; character_id: string; summary: string; open_threads: string[] | null; updated_at: string }[] | null) ?? []
    ).map((row) => ({
      sessionId: row.session_id,
      characterId: row.character_id,
      summary: row.summary,
      openThreads: row.open_threads ?? [],
      updatedAt: row.updated_at,
    }));
  },

  async deleteNote(sessionId: string): Promise<void> {
    const { error } = await supabase.from("conversation_summaries").update({ summary: "", open_threads: [] }).eq("session_id", sessionId);
    if (error) throw error;
  },

  // -- server calls --------------------------------------------------------
  async parseImport(text: string): Promise<{ candidates: ImportCandidate[]; skipped: number; truncated: boolean; method: "ai" | "lines" }> {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    const response = await fetch("/api/memory", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action: "parse-import", text }),
    });
    if (!response.ok) throw new Error("import_failed");
    return (await response.json()) as { candidates: ImportCandidate[]; skipped: number; truncated: boolean; method: "ai" | "lines" };
  },
};
