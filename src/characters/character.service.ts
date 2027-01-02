import {
  characterRepository,
  type CharacterRow,
  type CharacterInput,
  type CharacterUpdateInput,
} from "./character.repository";
import { tr } from "../i18n";
import { isSupabaseConfigured } from "../lib/supabase";
import type { CharacterPreview } from "../data/characters";
import { traitLabel } from "../create/labels";
import { parseCharacterVoice, parseGender, type CharacterVoice, type Gender } from "../voice/voiceTypes";

// Character Service → Character Repository → Supabase. This file never
// imports the Supabase client directly, and never imports an LLM SDK.
// that boundary is what lets the Conversation Engine sit on top later
// without this layer changing.

const MOTIFS = ["spark", "chevron", "star", "moon", "leaf"] as
const;

/** Deterministic, not random, the same character always gets the same tint. */
function hueFromId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return hash % 360;
}

function toPreview(row: CharacterRow): CharacterPreview {
  const hue = hueFromId(row.id);
  const motif = MOTIFS[hue % MOTIFS.length];
  const primaryTrait = row.traits[0];
  
  return {
    id: row.id,
    name: row.name,
    tagline: row.traits.length > 0 ? row.traits.slice(0, 2).join(" · ") : row.backstory ?? "",
    tag: primaryTrait ?? tr("character.new"),
    hue,
    motif,
    descriptor: row.traits.length > 0 ? row.traits.join(", ") : undefined,
    backstory: row.backstory ?? undefined,
    traits: row.traits,
    speakingStyle: row.speaking_style ?? undefined,
    temperament: row.temperament ?? undefined,
    behavioralRules: row.behavioral_rules,
    presence: primaryTrait ? tr("character.presence", { trait: traitLabel(primaryTrait).toLowerCase() }) : undefined,
    avatarUrl: row.avatar_url ?? undefined,
    ownerId: row.owner_id ?? undefined,
    isSystem: row.is_system,
    visibility: row.visibility,
    createdAt: row.created_at,
    voice: parseCharacterVoice(row.voice),
    gender: parseGender(row.gender),
    retiredAt: row.retired_at ?? undefined,
  };
}

/** Home/Discover data source: real public characters only. */
export async function listDiscoverCharacters(): Promise < CharacterPreview[] > {
  if (!isSupabaseConfigured) return [];

  const rows = await characterRepository.getPublicCharacters();
  return rows.filter((row) => !row.is_system && !row.retired_at).map(toPreview);
}

/** A signed-in user's own characters (private + public), newest first. */
export async function listOwnCharacters(ownerId: string): Promise < CharacterPreview[] > {
  if (!isSupabaseConfigured) return [];
  const rows = await characterRepository.getOwnCharacters(ownerId);
  // A removed character leaves the lists. Its row and chats stay, and getCharacter still finds it so old chats open.
  return rows.filter((row) => !row.retired_at).map(toPreview);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Single character lookup for the profile and conversation screens.
 * Character ids are UUIDs, so anything else (an old or mistyped link) is
 * "not found" right away instead of sending a bad query to the database.
 */
export async function getCharacter(id: string): Promise < CharacterPreview | null > {
  if (!isSupabaseConfigured || !UUID_PATTERN.test(id)) return null;

  const row = await characterRepository.getCharacterById(id);
  return row ? toPreview(row) : null;
}

export async function createCharacter(ownerId: string, input: CharacterInput): Promise < CharacterPreview > {
  const row = await characterRepository.createCharacter(ownerId, input);
  return toPreview(row);
}

export async function updateCharacter(id: string, input: CharacterUpdateInput): Promise < CharacterPreview > {
  const row = await characterRepository.updateCharacter(id, input);
  return toPreview(row);
}

export async function deleteCharacter(id: string): Promise < void > {
  await characterRepository.deleteCharacter(id);
}

export type AvatarChoice = { kind: "url"; url: string } | { kind: "file"; blob: Blob };

/**
 * Changes a character's picture. Only the owner may do it (the database enforces this too), platform characters
 * cannot be changed, and only the avatar field is written: name, personality, rules, visibility, owner, chats and
 * memories are never touched. Returns the updated character so every screen can show the new picture.
 */
export async function changeCharacterAvatar(userId: string, character: CharacterPreview, choice: AvatarChoice): Promise<CharacterPreview> {
  if (character.isSystem || !character.ownerId || character.ownerId !== userId) throw new Error("not_owner");
  const url = choice.kind === "url" ? choice.url : await characterRepository.uploadAvatarFile(userId, character.id, choice.blob);
  let row: CharacterRow;
  try {
    row = await characterRepository.setAvatar(character.id, url);
  } catch (error) {
    // The picture was uploaded but never attached to the character, so clean it up.
    if (choice.kind === "file") await characterRepository.removeAvatarFile(userId, url).catch(() => undefined);
    throw error;
  }
  if (character.avatarUrl && character.avatarUrl !== url) await characterRepository.removeAvatarFile(userId, character.avatarUrl).catch(() => undefined);
  return toPreview(row);
}

/**
 * Gives a character its own voice (or null for Default). Only the owner may, the database enforces this too, and
 * only the voice field is written, so personality, rules, memories and chats are never touched. Other characters
 * keep their own voices.
 */
export async function changeCharacterVoice(userId: string, character: CharacterPreview, voice: CharacterVoice | null): Promise<CharacterPreview> {
  if (character.isSystem || !character.ownerId || character.ownerId !== userId) throw new Error("not_owner");
  const row = await characterRepository.setVoice(character.id, voice);
  return toPreview(row);
}

/**
 * Saves a character's gender and its explicit voice choice in one update. Owner only (the database enforces it too).
 * A null voice means "automatic": the voice then follows gender at playback and is never written, so changing gender
 * can never overwrite a voice the owner picked by hand.
 */
export async function changeCharacterVoiceProfile(userId: string, character: CharacterPreview, gender: Gender, voice: CharacterVoice | null): Promise<CharacterPreview> {
  if (character.isSystem || !character.ownerId || character.ownerId !== userId) throw new Error("not_owner");
  const row = await characterRepository.setVoiceProfile(character.id, gender === "unspecified" ? null : gender, voice);
  return toPreview(row);
}

/** Whether this person may edit this character's picture. Used to decide if the pencil is shown. A removed character cannot be edited. */
export function canEditCharacter(userId: string | undefined, character: CharacterPreview): boolean {
  return Boolean(userId && !character.isSystem && !character.retiredAt && character.ownerId && character.ownerId === userId);
}

/**
 * The short code the server gives when it refuses a removal (for example "has_other_chats"), or "unknown".
 * The server is the one that decides, this only reads its answer.
 */
export function removalErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String((error as { message: unknown }).message) : "";
  const known = ["has_other_chats", "under_review", "not_allowed", "character_retired", "system_character", "character_not_found", "invalid_reason", "not_owner", "not_signed_in"];
  return known.find((code) => message.includes(code)) ?? "unknown";
}

/**
 * Takes a character's picture off, and nothing else. The character keeps its name, chats and memories and shows
 * its drawn art again. The server decides whether the stored file may go: only the creator's own upload that no
 * other character uses. The shared library pictures are never deleted. If deleting the file fails the character is
 * already fine, so that failure is ignored and the file is simply left for cleanup.
 */
export async function removeCharacterPicture(userId: string, character: CharacterPreview): Promise<CharacterPreview> {
  if (!canEditCharacter(userId, character)) throw new Error("not_owner");
  const result = await characterRepository.removePicture(character.id);
  if (result.filePath) await characterRepository.removeAvatarFileAt(userId, result.filePath).catch(() => undefined);
  const row = await characterRepository.getCharacterById(character.id);
  if (!row) throw new Error("character_not_found");
  return toPreview(row);
}

/**
 * Removes a character the creator no longer wants, by retiring it: it leaves the lists, takes no new chats, its
 * reminders stop, and everything already said is kept and stays readable. Nothing is deleted. The server refuses
 * while someone else has chats with it or a report about it is open.
 */
export async function retireCharacter(userId: string, character: CharacterPreview): Promise<CharacterPreview> {
  if (!canEditCharacter(userId, character)) throw new Error("not_owner");
  await characterRepository.retire(character.id, "");
  const row = await characterRepository.getCharacterById(character.id);
  if (!row) throw new Error("character_not_found");
  return toPreview(row);
}

// ---------------------------------------------------------------------------------------------------------------
// Owner tools. These call the very same server functions the creator uses, so there is one set of rules. The server
// lets a platform admin through, requires a reason, and writes who did it to the removal log.
// ---------------------------------------------------------------------------------------------------------------

export type { AdminCharacterRow } from "./character.repository";

export function adminListCharacters(query: string) {
  return characterRepository.adminList(query);
}

/** Takes a picture off someone else's character. The stored file is left for cleanup (an admin session cannot delete another person's file). */
export function adminRemovePicture(characterId: string, reason: string) {
  return characterRepository.removePicture(characterId, reason);
}

/** Retires a character on the owner's authority, with the reason recorded. Nothing is deleted. */
export function adminRetireCharacter(characterId: string, reason: string) {
  return characterRepository.retire(characterId, reason);
}
