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
