import { supabase } from "../lib/supabase";

const TABLE = "avatar_settings";

/** What one person tells one avatar: facts about themselves, and how to act. */
export interface AvatarSettings {
  aboutMe: string;
  instructions: string;
}

export const EMPTY_AVATAR_SETTINGS: AvatarSettings = { aboutMe: "", instructions: "" };

export const AVATAR_SETTINGS_MAX_LENGTH = 1500;

/** Row Level Security keeps each person to their own rows. */
export const avatarSettingsRepository = {
  async get(userId: string, characterId: string): Promise<AvatarSettings> {
    const { data, error } = await supabase
      .from(TABLE)
      .select("about_me, instructions")
      .eq("user_id", userId)
      .eq("character_id", characterId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return EMPTY_AVATAR_SETTINGS;
    const row = data as { about_me: string | null; instructions: string | null };
    return { aboutMe: row.about_me ?? "", instructions: row.instructions ?? "" };
  },

  async save(userId: string, characterId: string, settings: AvatarSettings): Promise<void> {
    const { error } = await supabase.from(TABLE).upsert(
      {
        user_id: userId,
        character_id: characterId,
        about_me: settings.aboutMe.trim(),
        instructions: settings.instructions.trim(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,character_id" }
    );
    if (error) throw error;
  },
};
