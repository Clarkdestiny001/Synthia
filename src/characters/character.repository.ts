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
  /** Set when the character has been removed from use. The row, chats and memories are kept. Missing until the removal migration runs. */
  retired_at?: string | null;
  retired_reason?: string | null;
}

/** What the server reports after a picture removal. */
export interface PictureRemovalResult {
  changed: boolean;
  /** The uploaded file that is safe to delete (the creator's own upload, used by no other character). Null means leave the file alone. */
  filePath: string | null;
  /** An uploaded file was detached but could not be deleted by this person, so it is left for cleanup. */
  fileLeftForCleanup: boolean;
}

/** What the server reports after retiring a character. */
export interface RetireResult {
  changed: boolean;
  chats: number;
  otherUsersChats: number;
  memories: number;
  reports: number;
}

/** One row of the Admin Centre character list. */
export interface AdminCharacterRow {
  id: string;
  name: string;
  visibility: "private" | "public";
  ownerId: string | null;
  ownerEmail: string | null;
  hasUpload: boolean;
  hasPicture: boolean;
  retiredAt: string | null;
  retiredReason: string | null;
  chats: number;
  otherUsersChats: number;
  memories: number;
  reports: number;
  openReports: number;
  openEscalations: number;
  investigations: number;
  createdAt: string;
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

  /**
   * Asks the server to detach the picture. The server decides who may, and whether the stored file may be deleted.
   * The library pictures are shared files and are never deleted.
   */
  async removePicture(id: string, reason?: string): Promise<PictureRemovalResult> {
    const { data, error } = await supabase.rpc("remove_character_picture", { p_character_id: id, p_reason: reason ?? null });
    if (error) throw error;
    const body = (data ?? {}) as { changed?: boolean; file_path?: string | null; file_left_for_cleanup?: boolean };
    return { changed: Boolean(body.changed), filePath: body.file_path ?? null, fileLeftForCleanup: Boolean(body.file_left_for_cleanup) };
  },

  /** Asks the server to retire a character. Nothing is deleted. The server checks who is asking and what is attached. */
  async retire(id: string, reason: string): Promise<RetireResult> {
    const { data, error } = await supabase.rpc("retire_character", { p_character_id: id, p_reason: reason, p_confirm: "RETIRE" });
    if (error) throw error;
    const body = (data ?? {}) as Record<string, unknown>;
    const num = (value: unknown) => (typeof value === "number" ? value : 0);
    return { changed: Boolean(body.changed), chats: num(body.chats), otherUsersChats: num(body.other_users_chats), memories: num(body.memories), reports: num(body.reports) };
  },

  /** Owner tool list. The server refuses anyone who is not a platform admin. */
  async adminList(query: string): Promise<AdminCharacterRow[]> {
    const { data, error } = await supabase.rpc("admin_list_characters", { p_query: query.trim() || null });
    if (error) throw error;
    const rows = (data ?? []) as Record<string, unknown>[];
    const num = (value: unknown) => Number(value ?? 0);
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      visibility: row.visibility === "public" ? "public" : "private",
      ownerId: typeof row.owner_id === "string" ? row.owner_id : null,
      ownerEmail: typeof row.owner_email === "string" ? row.owner_email : null,
      hasUpload: Boolean(row.has_upload),
      hasPicture: Boolean(row.has_picture),
      retiredAt: typeof row.retired_at === "string" ? row.retired_at : null,
      retiredReason: typeof row.retired_reason === "string" ? row.retired_reason : null,
      chats: num(row.chats),
      otherUsersChats: num(row.other_users_chats),
      memories: num(row.memories),
      reports: num(row.reports),
      openReports: num(row.open_reports),
      openEscalations: num(row.open_escalations),
      investigations: num(row.investigations),
      createdAt: String(row.created_at),
    }));
  },

  /** Deletes one uploaded picture by its path in the bucket, after the server said it is safe. Only inside the person's own folder. */
  async removeAvatarFileAt(userId: string, path: string): Promise<void> {
    if (!path.startsWith(`${userId}/`)) return;
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
  },

  async deleteCharacter(id: string): Promise<void> {
    const { error } = await supabase.from(TABLE).delete().eq("id", id);
    if (error) throw error;
  },
};
