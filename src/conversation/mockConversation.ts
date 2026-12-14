import { tr } from "../i18n/store";
/**
 * Mock conversation layer for the demo experience.
 *
 * Everything here is deterministic local data, there is no LLM call and
 * no Supabase read/write. This is deliberately isolated from
 * ConversationScreen: when the real Conversation Engine / LLMProvider
 * exists, only this file needs to be swapped out (or the functions below
 * re-implemented against it), the screen just calls `generateMockReply`
 * and `getTypingLabel` without knowing where the words come from.
 */

export interface ConversationMessage {
  id: string;
  role: "character" | "user";
  content: string;
}

/**
 * Characters with an existing "Continue talking" entry on Home open
 * already mid-conversation. Everyone else opens empty, with just an
 * intro line, covering both the "empty" and "active" states naturally
 * instead of a dev toggle.
 */
const SEED_ROLES: Record<string, ConversationMessage["role"][]> = {
  aria: ["character", "user", "character"],
  kestrel: ["character", "user", "character"],
  sable: ["character", "user", "character"],
};

/**
 * The opening lines are written in the app language the person has selected at the moment the chat is created.
 * They come from the translation dictionaries, so no language is special-cased here, and a chat that already
 * exists keeps the lines it was created with. Once the person writes, the server answers in the language of
 * their message.
 */
const SEED_KEYS = {
  aria: ["greeting.aria.1", "greeting.aria.2", "greeting.aria.3"],
  kestrel: ["greeting.kestrel.1", "greeting.kestrel.2", "greeting.kestrel.3"],
  sable: ["greeting.sable.1", "greeting.sable.2", "greeting.sable.3"],
} as const;

/** Characters with a hand-written opening line. Everyone else gets the default line with their name in it. */
const INTRO_KEYS = {
  nova: "greeting.nova",
  wren: "greeting.wren",
} as const;

/** Returns the conversation a character opens with: existing history if
 *  there is one, otherwise a single intro line (the "empty" state). */
export function getInitialMessages(characterId: string, characterName: string): ConversationMessage[] {
  if (characterId === "aria" || characterId === "kestrel" || characterId === "sable") {
    const roles = SEED_ROLES[characterId];
    return SEED_KEYS[characterId].map((key, index) => ({ id: `${characterId}-seed-${index + 1}`, role: roles[index], content: tr(key) }));
  }

  const intro =
    characterId === "nova" || characterId === "wren" ? tr(INTRO_KEYS[characterId]) : tr("greeting.default", { name: characterName });
  return [{ id: `${characterId}-intro`, role: "character", content: intro }];
}

const REPLY_POOLS: Record<string, string[]> = {
  aria: [
    "Okay wait, tell me more about that.",
    "I wasn't expecting that answer. I like it.",
    "That's such a you thing to say.",
    "Hm. Now I have twelve more questions.",
  ],
  kestrel: [
    "Bold claim. I'm not sure I believe it.",
    "Sure. Whatever helps you sleep.",
    "That's almost a good point.",
    "I'll allow it. Barely.",
  ],
  nova: [
    "Wait, that's actually a great idea, we should do it.",
    "Ooh, tell me more, tell me more.",
    "I love where this is going.",
    "That sounds like the start of a story.",
  ],
  sable: [
    "Noted.",
    "I'm listening.",
    "That's fair.",
    "I don't say this often, but, go on.",
  ],
  wren: [
    "I'll remember you said that.",
    "That sounds like it mattered to you.",
    "Take your time, I'm not going anywhere.",
    "Thank you for telling me that.",
  ],
  // Used for any character not in the pools above, real user-created
  // characters, for now, until a real Conversation Engine replaces this
  // whole mock layer.
  __default: [
    "Tell me more about that.",
    "I hadn't thought about it that way.",
    "Go on.",
    "That's interesting, what made you think of that?",
  ],
};

/** Deterministic demo reply, cycles through a per-character pool by turn
 *  count, so the same character never sounds interchangeable with another. */
export function generateMockReply(characterId: string, turnIndex: number): string {
  const pool = REPLY_POOLS[characterId] ?? REPLY_POOLS.__default;
  return pool[turnIndex % pool.length];
}

/** Brief, character-named responding state, not a generic spinner. */
export function getTypingLabel(characterName: string): string {
  return tr("chat.typing", { name: characterName });
}
