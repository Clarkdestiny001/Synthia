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
