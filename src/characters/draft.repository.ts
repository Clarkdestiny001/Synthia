import { supabase } from "../lib/supabase";

const TABLE = "character_drafts";

/** Row shape exactly as it exists in the `character_drafts` table. */
export interface DraftRow {
  id: string;
  owner_id: string;
  data: unknown;
  step: number;
  created_at: string;
  updated_at: string;
}

/**
 * Drafts live in their own table, never in `characters`. Row level security limits every call to the signed-in
 * owner, so another person's drafts cannot be read or changed even by guessing an id.
 */
export const draftRepository = {
  async list(ownerId: string, limit = 20): Promise<DraftRow[]> {
    const { data, error } = await supabase
      .from(TABLE)
      .select()
      .eq("owner_id", ownerId)
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data as DraftRow[] | null) ?? [];
  },

  async insert(ownerId: string, content: unknown, step: number): Promise<DraftRow> {
    const { data, error } = await supabase.from(TABLE).insert({ owner_id: ownerId, data: content, step }).select().single();
    if (error) throw error;
    return data as DraftRow;
  },

  /** Returns null when the draft no longer exists (deleted elsewhere), so the caller can start a new one. */
  async update(id: string, ownerId: string, content: unknown, step: number): Promise<DraftRow | null> {
    const { data, error } = await supabase
      .from(TABLE)
      .update({ data: content, step })
      .eq("id", id)
      .eq("owner_id", ownerId)
      .select()
      .maybeSingle();
    if (error) throw error;
    return (data as DraftRow | null) ?? null;
  },

  async remove(id: string, ownerId: string): Promise<void> {
    const { error } = await supabase.from(TABLE).delete().eq("id", id).eq("owner_id", ownerId);
    if (error) throw error;
  },
};
