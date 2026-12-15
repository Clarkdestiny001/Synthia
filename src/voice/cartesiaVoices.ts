/**
 * The hosted (Cartesia) voices Synthia offers for chat speech. This is the one place to change them.
 *
 * Both IDs were read from Cartesia's own voice library (cartesia.ai/voices/library); Skylar's is also in their
 * docs (Sonic 3.6 page). To use another voice later, change the id here, or set VITE_CARTESIA_FEMALE_VOICE_ID /
 * VITE_CARTESIA_MALE_VOICE_ID in the environment. Voice ids are not secret. The API key is, and only the server has it.
 *
 * A saved voice stores "cartesia:<id>" in the existing voice field (uri), so no database change is needed.
 */

import type { CharacterVoice, Gender } from "./voiceTypes";

export const CARTESIA_PREFIX = "cartesia:";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fromEnv(name: string, fallback: string): string {
  const value = (import.meta.env as Record<string, string | undefined>)[name]?.trim();
  return value && UUID.test(value) ? value : fallback;
}

export interface CartesiaVoiceDef {
  id: string;
  name: string;
  feel: "masculine" | "feminine";
  /** The voice's home language, shown as its accent. It can still be asked to speak other languages. */
  lang: string;
}

export const CARTESIA_VOICES: CartesiaVoiceDef[] = [
  { id: fromEnv("VITE_CARTESIA_FEMALE_VOICE_ID", "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4"), name: "Skylar", feel: "feminine", lang: "en-US" },
  { id: fromEnv("VITE_CARTESIA_MALE_VOICE_ID", "30894953-bcce-41fe-892c-15ce19c843ff"), name: "Parker", feel: "masculine", lang: "en-US" },
];

/**
 * The voice a character uses when its creator has not picked one: female gets the female voice, male the male
 * voice. Non-binary and Unspecified have no gendered default, so they get the first voice until the creator picks.
 * This is worked out when needed and never saved, so changing the gender changes the default, while a voice the
 * creator picked is stored on the character and is never touched.
 */
export function defaultVoiceFor(gender: Gender | undefined): CharacterVoice | null {
  // Only Female and Male have an automatic voice. Non-binary and Unspecified wait for the creator to choose.
  const feel = gender === "male" ? "masculine" : gender === "female" ? "feminine" : null;
  const voice = feel ? CARTESIA_VOICES.find((item) => item.feel === feel) : undefined;
  if (!voice) return null;
  return { uri: cartesiaUri(voice.id), name: voice.name, lang: voice.lang };
}

export function isCartesiaUri(uri: string | null | undefined): boolean {
  return typeof uri === "string" && uri.startsWith(CARTESIA_PREFIX);
}

export function cartesiaIdFromUri(uri: string): string {
  return uri.slice(CARTESIA_PREFIX.length);
}

export function cartesiaUri(id: string): string {
  return CARTESIA_PREFIX + id;
}

export function findCartesiaVoice(uri: string): CartesiaVoiceDef | null {
  if (!isCartesiaUri(uri)) return null;
  const id = cartesiaIdFromUri(uri);
  return CARTESIA_VOICES.find((voice) => voice.id === id) ?? null;
}

/** Language codes Cartesia lists for its current models. Text in any other language is reported as unsupported, never spoken in another voice. */
export const CARTESIA_LANGUAGES: ReadonlySet<string> = new Set(
  "en fr de es pt zh ja hi it ko nl pl ru sv tr tl bg ro ar cs el fi hr ms sk da ta uk hu no vi bn th he ka id te gu kn ml mr pa or ur".split(" ")
);
