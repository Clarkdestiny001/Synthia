/**
 * The greeting Synthia opens an empty HQ discussion with. It is only shown on screen: it is never saved and never
 * sent to the model, so it cannot pile up in the history or be repeated by her in later replies.
 */
export const HQ_GREETINGS: string[] = [
  "Hey Boss, what are we working on today?",
  "Hey Boss, what can I do for you today?",
  "Boss! What's on the list today?",
  "Hey Boss, ready when you are. What do we need to sort out?",
  "Hey Boss, what's up? Tell me what you want to look at.",
];

/** The same discussion always gets the same greeting, so it never changes while you look at it. */
export function hqGreeting(seed: string | null | undefined): string {
  const text = seed ?? "";
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return HQ_GREETINGS[hash % HQ_GREETINGS.length];
}

export interface GreetingState {
  /** The open discussion, or null for a new one that has not been started yet (nothing is saved until the first message). */
  activeId: string | null;
  /** The discussion that was started from the greeting in this session. Cleared as soon as another discussion is opened. */
  greetedId: string | null;
  /** The list of discussions has loaded. */
  ready: boolean;
}

/**
 * Whether the greeting shows. Only for a genuinely new discussion (none open yet), and for the one that was just
 * started from it. It never depends on a saved message or on a response, and never shows for an existing discussion,
 * not even while that one is still loading or if it turns out to be empty.
 */
export function shouldShowGreeting(state: GreetingState): boolean {
  if (!state.ready) return false;
  if (state.activeId === null) return true;
  return state.greetedId !== null && state.activeId === state.greetedId;
}

/** A fresh seed for each new discussion, so different new discussions can open with different lines. */
export function newGreetingSeed(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
