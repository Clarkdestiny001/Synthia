/**
 * Small pure helpers for the chat screen. No React, no network, so they are easy to test.
 */

export const MAX_IMAGE_PROMPT = 600;

/** "08:24 AM" style time in the person's own locale and time zone. Empty for a bad date. */
export function formatTime(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** True when two timestamps fall on different calendar days (local time). */
export function isNewDay(previousIso: string | null, iso: string): boolean {
  const next = new Date(iso);
  if (Number.isNaN(next.getTime())) return false;
  if (!previousIso) return true;
  const previous = new Date(previousIso);
  if (Number.isNaN(previous.getTime())) return true;
  return startOfDay(previous) !== startOfDay(next);
}

/** "Today", "Yesterday", or a short date. */
export function dayLabel(iso: string, now: Date = new Date(), locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** Tidies an image description: trims, collapses whitespace, caps the length. */
export function cleanImagePrompt(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_IMAGE_PROMPT);
}

/** What is saved as the person's message when they ask for a picture. */
export function imageRequestText(prompt: string): string {
  return `Generate an image: ${prompt}`;
}

/** The caption saved with a generated picture. Plain and honest, it just repeats the request. */
export function generatedImageCaption(prompt: string): string {
  return `Image: ${prompt}`;
}

export function isImageMime(mime: string): boolean {
  return mime.toLowerCase().startsWith("image/");
}

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/** Only these come back from the generator and are accepted for saving. */
export function isAllowedGeneratedMime(mime: string): boolean {
  return mime in IMAGE_EXT;
}

/** Turns the generator's base64 picture into a File that can go through the normal upload. */
export function base64ToFile(base64: string, mime: string, baseName = "generated"): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const ext = IMAGE_EXT[mime] ?? "png";
  return new File([bytes], `${baseName}-${Date.now()}.${ext}`, { type: mime });
}

/** Keyboard is considered open when the visible area is clearly shorter than the window. */
export function isKeyboardOpen(windowHeight: number, visibleHeight: number): boolean {
  return windowHeight - visibleHeight > 120;
}

/** Generated pictures are saved with a name made by base64ToFile. Uploads keep the person's own file name. */
export function isGeneratedAttachment(attachment: { name: string }): boolean {
  return /^generated-\d+\.(png|jpe?g|webp)$/i.test(attachment.name);
}

/* ---------------------------------------------------------------------------
 * Asking for a picture in plain conversation.
 *
 * Deliberately strict: a message only counts when it STARTS like an instruction to make a picture
 * ("draw a cat", "can you paint a sunset", "generate an image of a fox"). Talk about drawing, questions
 * about how to draw, or the word "picture" in passing never trigger anything.
 * ------------------------------------------------------------------------- */

export type ImageIntent = { kind: "none" } | { kind: "generate"; prompt: string } | { kind: "clarify" };

/** The short question a character asks when a request for a picture does not say what to draw. */
export const IMAGE_CLARIFY_QUESTION = "What should the picture show? Tell me the subject and the style you want, and I'll make it.";

const MEDIA = "(?:pictures?|images?|photos?|photographs?|drawings?|illustrations?|paintings?|portraits?|artworks?|sketch(?:es)?|wallpapers?|posters?|logos?|selfies?)";
const LEAD = new RegExp(
  "^(?:(?:hey|hi|hello|ok|okay|so|now|then|alright|yo)[,!.]?\\s+)*" +
    "(?:(?:please|pls|plz)[,]?\\s+)?" +
    "(?:(?<q>(?:can|could|would|will)\\s+you\\s+(?:please\\s+|pls\\s+)?)" +
    "|(?:i\\s+want|i\\s+need|i'd\\s+like|i\\s+would\\s+like)\\s+you\\s+to\\s+" +
    "|would\\s+you\\s+mind\\s+|go\\s+ahead\\s+and\\s+)?" +
    "(?:(?:please|pls|plz)[,]?\\s+)?"
);
const ART_VERB = /^(?:draw|paint|sketch|illustrate|doodle)\b\s*(.*)$/;
const MAKE_PICTURE = new RegExp(
  "^(?:generate|create|make|produce|render|design)\\b(?:\\s+(?:me|us|for\\s+me))?\\s+(?:an?|the|some|another|one\\s+more)\\s+((?:[\\w'-]+\\s+){0,3}?)" +
    MEDIA +
    "\\b\\s*(.*)$"
);
const IDIOM = /^(?:an? |the |some )?(?:conclusions?|attention|breath|breaths|blood|curtains?|town|inspiration|comparisons?|parallels?|lots|straws?|cards?|lessons?|salary|from|on|upon|back|near|closer|out|up|away|in|lines?)\b/;
const VAGUE_SUBJECT = /^(?:me|us|for me|for us|something|anything|me something|me anything|something for me|something cool|something nice|a picture|an image|please|pls)?[\s.!?]*$/;
const VAGUE_WORDS = new Set(["nice", "cool", "good", "great", "beautiful", "pretty", "random", "quick", "new", "different", "fun", "cute", "simple", "little", "small", "big"]);
const PREPOSITION = /^(?:of|for|about|showing|with|that|where|in|on|featuring|depicting|like|using|based)\b/;

export function detectImageIntent(raw: string): ImageIntent {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text || text.length > 400) return { kind: "none" };
  const lower = text.toLowerCase();

  const lead = LEAD.exec(lower);
  const rest = lower.slice(lead ? lead[0].length : 0);
  const isQuestion = Boolean(lead?.groups?.q);
  const generate: ImageIntent = { kind: "generate", prompt: cleanImagePrompt(text) };

  const art = ART_VERB.exec(rest);
  if (art) {
    const subject = art[1].replace(/[\s.!?]+$/, "").trim();
    if (subject === "") return isQuestion ? { kind: "none" } : { kind: "clarify" };
    if (VAGUE_SUBJECT.test(subject)) return { kind: "clarify" };
    if (IDIOM.test(subject)) return { kind: "none" };
    return generate;
  }

  const make = MAKE_PICTURE.exec(rest);
  if (make) {
    const chain = make[1].trim().split(/\s+/).filter((word) => word && !VAGUE_WORDS.has(word));
    const tail = make[2].replace(/^(?:please|pls)\b/, "").trim();
    if (PREPOSITION.test(tail)) return generate;
    if (tail === "" || /^[.!?]*$/.test(tail)) return chain.length > 0 ? generate : { kind: "clarify" };
    return { kind: "none" };
  }

  return { kind: "none" };
}
