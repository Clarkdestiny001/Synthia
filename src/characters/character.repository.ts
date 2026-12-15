import { supabase } from "../lib/supabase";
import type { CharacterVoice } from "../voice/voiceTypes";

const TABLE = "characters";
export const AVATAR_BUCKET = "character-avatars";

/** Row shape exactly as it exists in the `characters` table. */
export interface CharacterRow {
  id: string;
  owner_id: string | null;
  is_system: boolean;
  name: string;
  avatar_url: string | null;
  visibility: "private" | "public";
  traits: string[];
  speaking_style: string | null;
  temperament: string | null;
  backstory: string | null;
  behavioral_rules: string[];
  /** Added by the voice migration. Missing until then, which simply means "Default". */
  voice?: unknown;
  /** Added by the gender migration. Null or missing means Unspecified. */
  gender?: unknown;
  created_at: string;
  updated_at: string;
}

export interface CharacterInput {
  name: string;
  avatarUrl?: string;
  visibility: "private" | "public";
  traits: string[];
  speakingStyle?: string;
  temperament?: string;
  backstory?: string;
  behavioralRules?: string[];
  /** Left out unless a voice is being set or cleared, so saving a character never depends on the voice column. */
  voice?: CharacterVoice | null;
  /** Left out for Unspecified, so characters made without one are saved exactly as before. */
  gender?: "female" | "male" | "non_binary" | null;
}

export type CharacterUpdateInput = Partial<CharacterInput>;

function toRow(input: CharacterUpdateInput, ownerId?: string): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (ownerId) row.owner_id = ownerId;
  if (input.name !== undefined) row.name = input.name;
  if (input.avatarUrl !== undefined) row.avatar_url = input.avatarUrl || null;
  if (input.visibility !== undefined) row.visibility = input.visibility;
  if (input.traits !== undefined) row.traits = input.traits;
  if (input.speakingStyle !== undefined) row.speaking_style = input.speakingStyle || null;
  if (input.temperament !== undefined) row.temperament = input.temperament || null;
  if (input.backstory !== undefined) row.backstory = input.backstory || null;
  if (input.behavioralRules !== undefined) row.behavioral_rules = input.behavioralRules;
  if (input.voice !== undefined) row.voice = input.voice;
  if (input.gender !== undefined) row.gender = input.gender;
  return row;
}

/**
 * Only this file talks to Supabase for character data, everything above
 * it (character.service.ts, and the UI beyond that) goes through these
 * functions, never the `supabase` client directly. RLS on the `characters`
 * table is the actual security boundary; this layer doesn't re-implement it.
 */
export const characterRepository = {
  async createCharacter(ownerId: string, input: CharacterInput): Promise<CharacterRow> {
    const { data, error } = await supabase.from(TABLE).insert(toRow(input, ownerId)).select().single();
    if (error) throw error;
    return data as CharacterRow;
  },

  async getCharacterById(id: string): Promise<CharacterRow | null> {
    const { data, error } = await supabase.from(TABLE).select().eq("id", id).maybeSingle();
    if (error) throw error;
    return (data as CharacterRow | null) ?? null;
  },

  async getOwnCharacters(ownerId: string): Promise<CharacterRow[]> {
    const { data, error } = await supabase
      .from(TABLE)
      .select()
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data as CharacterRow[] | null) ?? [];
  },

  async getPublicCharacters(): Promise<CharacterRow[]> {
    const { data, error } = await supabase
      .from(TABLE)
      .select()
      .eq("visibility", "public")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data as CharacterRow[] | null) ?? [];
  },

  async updateCharacter(id: string, input: CharacterUpdateInput): Promise<CharacterRow> {
    const { data, error } = await supabase.from(TABLE).update(toRow(input)).eq("id", id).select().single();
    if (error) throw error;
    return data as CharacterRow;
  },

  /** Changes the picture and nothing else. The update names one column, so no other field can be touched. */
  async setAvatar(id: string, avatarUrl: string): Promise<CharacterRow> {
    const { data, error } = await supabase.from(TABLE).update({ avatar_url: avatarUrl }).eq("id", id).select().single();
    if (error) throw error;
    return data as CharacterRow;
  },

  /** Changes the voice and nothing else. Null puts the character back on Default. */
  async setVoice(id: string, voice: CharacterVoice | null): Promise<CharacterRow> {
    const { data, error } = await supabase.from(TABLE).update({ voice }).eq("id", id).select().single();
    if (error) throw error;
    return data as CharacterRow;
  },

  /** Changes gender and voice together and nothing else. A null voice keeps the automatic default. */
  async setVoiceProfile(id: string, gender: "female" | "male" | "non_binary" | null, voice: CharacterVoice | null): Promise<CharacterRow> {
    const { data, error } = await supabase.from(TABLE).update({ gender, voice }).eq("id", id).select().single();
    if (error) throw error;
    return data as CharacterRow;
  },

  /** Stores a picture in the owner's own folder of the public avatar bucket and returns its public address. */
  async uploadAvatarFile(userId: string, characterId: string, file: Blob): Promise<string> {
    const ext = file.type === "image/jpeg" ? "jpg" : "webp";
    const path = `${userId}/${characterId}-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
  },

  /** Removes an earlier uploaded picture. Best effort, and only inside the owner's own folder. */
  async removeAvatarFile(userId: string, publicUrl: string): Promise<void> {
    const marker = `/${AVATAR_BUCKET}/`;
    const at = publicUrl.indexOf(marker);
    if (at < 0) return;
    const path = decodeURIComponent(publicUrl.slice(at + marker.length).split("?")[0]);
    if (!path.startsWith(`${userId}/`)) return;
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
  },

  async deleteCharacter(id: string): Promise<void> {
    const { error } = await supabase.from(TABLE).delete().eq("id", id);
    if (error) throw error;
  },
};
