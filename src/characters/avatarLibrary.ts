/**
 * Synthia's avatar library: the pictures a character owner can pick from. The files live in /public/avatars,
 * so choosing one stores only its web address. Nothing is uploaded and nothing is generated here.
 */
export interface LibraryAvatar {
  id: string;
  label: string;
  url: string;
}

const NAMES = [
  "Pastel waves",
  "Neon dreamer",
  "Soft violet scarf",
  "Sunny curls",
  "Coral glow",
  "Braided bun",
  "Bubble sky",
  "Cosmic curls",
  "Golden afro",
  "Lilac hijab",
  "Long hair sparkle",
  "Electric blue",
  "Night braids",
];

export const AVATAR_LIBRARY: LibraryAvatar[] = NAMES.map((label, index) => {
  const n = String(index + 1).padStart(2, "0");
  return { id: `avatar-${n}`, label, url: `/avatars/avatar-${n}.webp` };
});
