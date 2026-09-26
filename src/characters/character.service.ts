import {
  characterRepository,
  type CharacterRow,
  type CharacterInput,
  type CharacterUpdateInput,
} from "./character.repository";
import { FALLBACK_CHARACTERS } from "./character.fallback";
import { isSupabaseConfigured } from "../lib/supabase";
import type { CharacterPreview } from "../data/characters";

// Character Service → Character Repository → Supabase. This file never
// imports the Supabase client directly, and never imports an LLM SDK —
// that boundary is what lets the Conversation Engine sit on top later
// without this layer changing.

const MOTIFS = ["spark", "chevron", "star", "moon", "leaf"] as
const;

/** Deterministic, not random — the same character always gets the same tint. */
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
    ownerId: row.owner_id,
    visibility: row.visibility,
    createdAt: row.created_at,
  };
}

/**
 * Home/Discover data source. Real public characters first; the isolated
 * fallback set only fills in when there aren't any yet, so the UI never
 * goes empty during early development.
 */
export async function listDiscoverCharacters(): Promise < CharacterPreview[] > {
  if (!isSupabaseConfigured) return FALLBACK_CHARACTERS;
  
  const rows = await characterRepository.getPublicCharacters();
  if (rows.length === 0) return FALLBACK_CHARACTERS;
  return rows.map(toPreview);
}

/** A signed-in user's own characters (private + public), newest first. */
export async function listOwnCharacters(ownerId: string): Promise < CharacterPreview[] > {
  if (!isSupabaseConfigured) return [];
  const rows = await characterRepository.getOwnCharacters(ownerId);
  return rows.map(toPreview);
}

/**
 * Single character lookup for the profile and conversation screens. Checks
 * Supabase first, then the fallback set — so opening /characters/aria still
 * works even before any real data exists.
 */
export async function getCharacter(id: string): Promise < CharacterPreview | null > {
  const fallbackMatch = FALLBACK_CHARACTERS.find((character) => character.id === id);
  if (!isSupabaseConfigured) return fallbackMatch ?? null;
  
  const row = await characterRepository.getCharacterById(id);
  if (row) return toPreview(row);
  return fallbackMatch ?? null;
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