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
const SEED_CONVERSATIONS: Record<string, ConversationMessage[]> = {
  aria: [
    { id: "aria-seed-1", role: "character", content: "You disappeared on me." },
    { id: "aria-seed-2", role: "user", content: "Had a lot going on." },
    { id: "aria-seed-3", role: "character", content: "I figured. But you know I'm curious, tell me everything." },
  ],
  kestrel: [
    { id: "kestrel-seed-1", role: "character", content: "Let me guess. You forgot I existed." },
    { id: "kestrel-seed-2", role: "user", content: "Not exactly." },
    { id: "kestrel-seed-3", role: "character", content: "Mm. Convincing." },
  ],
  sable: [
    { id: "sable-seed-1", role: "character", content: "You're back." },
    { id: "sable-seed-2", role: "user", content: "Yeah. Sorry it's been a while." },
    { id: "sable-seed-3", role: "character", content: "You don't have to apologize. I noticed, that's all." },
  ],
};

const INTRO_LINES: Record<string, string> = {
  nova: "Okay, you're here. Perfect timing. I have an idea.",
  wren: "Hi. I'm glad you came by. What's on your mind?",
};

/** Returns the conversation a character opens with: existing history if
 *  there is one, otherwise a single intro line (the "empty" state). */
export function getInitialMessages(characterId: string, characterName: string): ConversationMessage[] {
  const seed = SEED_CONVERSATIONS[characterId];
  if (seed) return seed;

  const intro = INTRO_LINES[characterId] ?? `Hey, I'm ${characterName}. Good to see you.`;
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
