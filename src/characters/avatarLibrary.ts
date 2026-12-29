import { tr } from "../i18n/store";
import type { TranslationKey } from "../i18n/dictionaries/types";

/**
 * Synthia's avatar library: the pictures a character owner can pick from. The files live in /public/avatars,
 * so choosing one stores only its web address. Nothing is uploaded and nothing is generated here.
 */
export interface LibraryAvatar {
  id: string;
  label: string;
  url: string;
}

const LABEL_KEYS: TranslationKey[] = [
  "create.avatarName.1",
  "create.avatarName.2",
  "create.avatarName.3",
  "create.avatarName.4",
  "create.avatarName.5",
  "create.avatarName.6",
  "create.avatarName.7",
  "create.avatarName.8",
  "create.avatarName.9",
  "create.avatarName.10",
  "create.avatarName.11",
  "create.avatarName.12",
  "create.avatarName.13",
  "create.avatarName.14",
  "create.avatarName.15",
  "create.avatarName.16",
  "create.avatarName.17",
  "create.avatarName.18",
  "create.avatarName.19",
  "create.avatarName.20",
  "create.avatarName.21",
  "create.avatarName.22",
  "create.avatarName.23",
];

export const AVATAR_LIBRARY: LibraryAvatar[] = LABEL_KEYS.map((labelKey, index) => {
  const n = String(index + 1).padStart(2, "0");
  // The label is looked up each time it is read, so it follows the current language.
  return {
    id: "avatar-" + n,
    get label(): string {
      return tr(labelKey);
    },
    url: "/avatars/avatar-" + n + ".webp",
  };
});