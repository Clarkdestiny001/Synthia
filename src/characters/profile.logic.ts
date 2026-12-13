import { tr } from "../i18n";
import type { CharacterPreview } from "../data/characters";

/** A short line under the name, from the character's real backstory (first sentence), else its traits. Never invented. */
export function shortDescription(character: Pick<CharacterPreview, "backstory" | "traits">): string | null {
  const story = character.backstory?.replace(/\s+/g, " ").trim();
  if (story) {
    const match = story.match(/^.+?[.!?](?=\s|$)/);
    const sentence = (match ? match[0] : story).trim();
    return sentence.length > 120 ? `${sentence.slice(0, 117).trimEnd()}...` : sentence;
  }
  const traits = (character.traits ?? []).filter(Boolean);
  return traits.length ? traits.slice(0, 3).join(", ") : null;
}

export interface TalkingPoint {
  key: "style" | "vibe" | "personality";
  label: string;
  text: string;
}

/** What makes this character interesting to talk to, taken only from the fields the character really has. */
export function talkingPoints(character: Pick<CharacterPreview, "speakingStyle" | "temperament" | "traits">): TalkingPoint[] {
  const points: TalkingPoint[] = [];
  if (character.speakingStyle?.trim()) points.push({ key: "style", label: tr("app.talkingPoint.style"), text: character.speakingStyle.trim() });
  if (character.temperament?.trim()) points.push({ key: "vibe", label: tr("app.talkingPoint.vibe"), text: character.temperament.trim() });
  const traits = (character.traits ?? []).filter(Boolean);
  if (traits.length) points.push({ key: "personality", label: tr("app.talkingPoint.personality"), text: traits.slice(0, 4).join(", ") });
  return points;
}

const KEY = "synthia.saved-characters";

/** "Save" keeps a list of character ids on this device. There is no account-wide saved list yet. */
export function readSaved(storage: Pick<Storage, "getItem"> | null): string[] {
  try {
    const raw = storage?.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function toggleSaved(storage: Pick<Storage, "getItem" | "setItem"> | null, id: string): boolean {
  const list = readSaved(storage);
  const has = list.includes(id);
  const next = has ? list.filter((x) => x !== id) : [...list, id];
  try {
    storage?.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: the toggle still shows for this visit */
  }
  return !has;
}
