/**
 * A voice a character was given. These are real device voice details (what the browser reports), never made up
 * labels. The name and language are kept next to the id so another device can find the same voice, or say plainly
 * that it is not there. No audio is ever stored.
 */
export interface CharacterVoice {
  uri: string;
  name: string;
  lang: string;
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