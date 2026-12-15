/**
 * A voice a character was given: one of Synthia's own voices, stored as a "cartesia:" address. The name and language
 * are kept next to the id so every screen can show it. No audio is ever stored.
 */
export interface CharacterVoice {
  uri: string;
  name: string;
  lang: string;
}

/** What the creator said the character is. Never guessed from a name, a picture or a voice. */
export type Gender = "female" | "male" | "non_binary" | "unspecified";
export const GENDERS: Gender[] = ["female", "male", "non_binary", "unspecified"];

/** Reads a stored gender. Missing or unknown (every older character) means Unspecified. */
export function parseGender(raw: unknown): Gender {
  return raw === "female" || raw === "male" || raw === "non_binary" ? raw : "unspecified";
}

export const MAX_VOICE_FIELD = 200;

/** Reads a stored voice back. Anything missing or the wrong type is "no voice chosen" (null). */
export function parseCharacterVoice(raw: unknown): CharacterVoice | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record < string,
    unknown > ;
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, MAX_VOICE_FIELD) : "");
  const uri = text(r.uri);
  if (!uri) return null;
  return { uri, name: text(r.name) || uri, lang: text(r.lang) };
}

export function sameVoice(a: CharacterVoice | null, b: CharacterVoice | null): boolean {
  if (!a || !b) return a === b;
  return a.uri === b.uri && a.name === b.name && a.lang === b.lang;
}