import type { CharacterPreview } from "../data/characters";

/** Only characters anyone may see: public, not platform characters, each once. Never anything private. */
export function listBrowsable(characters: CharacterPreview[]): CharacterPreview[] {
  const seen = new Set < string > ();
  const out: CharacterPreview[] = [];
  for (const c of characters) {
    if (seen.has(c.id) || c.isSystem || c.visibility === "private") continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}

export interface TraitChip {
  key: string;
  label: string;
  count: number;
}

/** The traits characters really have, most common first. Nothing is invented. */
export function traitChips(characters: CharacterPreview[], max = 8): TraitChip[] {
  const map = new Map < string,
    TraitChip > ();
  for (const c of characters) {
    const mine = new Set < string > ();
    for (const raw of c.traits ?? []) {
      const label = raw.trim();
      const key = label.toLowerCase();
      if (!key || mine.has(key)) continue;
      mine.add(key);
      const hit = map.get(key);
      if (hit) hit.count += 1;
      else map.set(key, { key, label, count: 1 });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, max);
}

function haystack(c: CharacterPreview): string {
  return [c.name, c.tag, c.tagline, c.descriptor, c.backstory, c.speakingStyle, c.temperament, ...(c.traits ?? [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** Search words must all appear in the name, traits or story. A trait chip keeps only characters with that trait. */
export function filterCharacters(characters: CharacterPreview[], query: string, traitKey: string | null): CharacterPreview[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return characters.filter((c) => {
    if (traitKey && !(c.traits ?? []).some((t) => t.trim().toLowerCase() === traitKey)) return false;
    if (words.length === 0) return true;
    const text = haystack(c);
    return words.every((w) => text.includes(w));
  });
}

/**
 * The featured character. A character marked featured wins; otherwise one with a picture, rotating once a day so
 * the spot does not always show the same person. The same day always gives the same answer.
 */
export function pickFeatured(characters: CharacterPreview[], now: Date = new Date()): CharacterPreview | null {
  if (characters.length === 0) return null;
  const marked = characters.filter((c) => c.featured);
  const withPicture = characters.filter((c) => c.avatarUrl);
  const pool = marked.length > 0 ? marked : withPicture.length > 0 ? withPicture : characters;
  const day = Math.floor(now.getTime() / 86400000);
  return pool[day % pool.length];
}

/** The character's own words: the first sentence or two of their story, else their traits. */
export function describe(c: CharacterPreview): string {
  const story = c.backstory?.trim();
  if (story) return story.length > 140 ? `${story.slice(0, 137).trimEnd()}...` : story;
  return c.tagline || "";
}