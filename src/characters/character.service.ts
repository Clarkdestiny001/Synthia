import {
  characterRepository,
  type CharacterRow,
  type CharacterInput,
  type CharacterUpdateInput,
} from "./character.repository";
import { isSupabaseConfigured } from "../lib/supabase";
import type { CharacterPreview } from "../data/characters";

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
    tag: primaryTrait ?? "New",
    hue,
    motif,
    descriptor: row.traits.length > 0 ? row.traits.join(", ") : undefined,
    backstory: row.backstory ?? undefined,
    traits: row.traits,
    speakingStyle: row.speaking_style ?? undefined,
    temperament: row.temperament ?? undefined,
    behavioralRules: row.behavioral_rules,
    presence: primaryTrait ? `Usually ${primaryTrait.toLowerCase()}` : undefined,
    avatarUrl: row.avatar_url ?? undefined,
    ownerId: row.owner_id ?? undefined,
    isSystem: row.is_system,
    visibility: row.visibility,
    createdAt: row.created_at,
  };
}

/** Home/Discover data source: real public characters only. */
export async function listDiscoverCharacters(): Promise < CharacterPreview[] > {
  if (!isSupabaseConfigured) return [];
  
  const rows = await characterRepository.getPublicCharacters();
  return rows.filter((row) => !row.is_system).map(toPreview);
}

/** A signed-in user's own characters (private + public), newest first. */
export async function listOwnCharacters(ownerId: string): Promise < CharacterPreview[] > {
  if (!isSupabaseConfigured) return [];
  const rows = await characterRepository.getOwnCharacters(ownerId);
  return rows.map(toPreview);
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