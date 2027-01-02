/**
 * Words for removing a picture or a character. Kept in one place so the wording is easy to review.
 * These are English only for now. A language without a translation here shows English, never a missing key.
 */
export const removalCopy = {
  removePicture: "Remove picture",
  removePictureTitle: (name: string) => `Remove ${name}'s picture?`,
  removePictureLines: (name: string) => [
    `${name} keeps their name, personality, chats and memories. Only the picture goes.`,
    `${name} will show the drawn art that every new character starts with. You can choose a new picture any time.`,
  ],
  removePictureConfirm: "Remove picture",
  removePictureBusy: "Removing...",
  removePictureKeep: "Keep picture",
  removePictureFailed: "We couldn't remove the picture. Check your connection and try again.",

  removeCharacter: "Remove character",
  removeCharacterTitle: (name: string) => `Remove ${name}?`,
  removeCharacterLines: (name: string, isPublic: boolean) => [
    `Nobody can start a new chat with ${name}. ${name} also stops sending reminders and messages.`,
    "Your past chats and memories are kept, and you can still open and read them.",
    isPublic
      ? `${name} disappears from Discover. Nothing is deleted.`
      : `${name} leaves your characters. Nothing is deleted.`,
    "This can't be undone from the app.",
  ],
  understand: "I understand",
  removeCharacterConfirm: (name: string) => `Remove ${name}`,
  removeCharacterBusy: "Removing...",
  keep: "Keep character",
  errorHasOtherChats: (name: string) =>
    `Other people have chats with ${name}, so it can't be removed yet. Removing a public character that other people talk to is not available yet.`,
  errorUnderReview: (name: string) => `There is an open report about ${name}, so it can't be removed until that has been reviewed.`,
  errorGeneric: "We couldn't remove this character. Check your connection and try again.",

  retiredBanner: (name: string) => `${name} was removed by its creator. You can read your past chats, but new messages are turned off.`,
  retiredPlaceholder: "This character was removed",
  retiredProfile: "Removed by its creator. Past chats stay readable.",
} as const;
