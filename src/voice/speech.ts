/**
 * Speech for the "read aloud" button, spoken by Cartesia through our own /api/speech.
 *
 * Which voice is used: the one saved on the character (or, for a character you do not own, the one chosen on this
 * device for it), otherwise the default for the character's gender. There is no global voice and no device voice
 * list. If Cartesia fails, nothing else speaks in its place: the screen is told why and the person can try again.
 *
 * The language comes from the words being spoken, never from the app or phone language, and nothing is translated.
 */

import { sameVoice, type CharacterVoice, type Gender } from "./voiceTypes";
import { CARTESIA_LANGUAGES, cartesiaIdFromUri, defaultVoiceFor, findCartesiaVoice, isCartesiaUri } from "./cartesiaVoices";
import { playSegments, primeAudio, stopCartesia, type FailKind } from "./cartesia";
import { detectSpeechLanguage } from "./detectLanguage";

export { sameVoice };
export type { CharacterVoice, FailKind };

/** Whether this browser can play audio at all. */
export const isSpeechSupported: boolean = typeof window !== "undefined" && typeof Audio !== "undefined";

// ---- Saved voice choices ---------------------------------------------------

const CHARACTER_VOICE_PREFIX = "synthia-voice-for-";

function readSaved(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeSaved(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Not saving is fine; the choice still applies for this visit.
  }
}

/** Only Cartesia voices count. A voice saved before they existed is ignored, never played. */
function onlyHosted(voice: CharacterVoice | null | undefined): CharacterVoice | null {
  return voice && isCartesiaUri(voice.uri) && findCartesiaVoice(voice.uri) ? voice : null;
}

/**
 * A voice picked on this device for a character the person does not own (a public character or Synthia). Owners
 * save the voice on the character itself; this is only for the rest, and it never touches anyone else's choice.
 */
export function getDeviceCharacterVoice(characterId: string): CharacterVoice | null {
  const raw = readSaved(CHARACTER_VOICE_PREFIX + characterId);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial < CharacterVoice > ;
    if (parsed && typeof parsed.uri === "string" && parsed.uri) {
      return onlyHosted({ uri: parsed.uri, name: typeof parsed.name === "string" ? parsed.name : parsed.uri, lang: typeof parsed.lang === "string" ? parsed.lang : "" });
    }
  } catch {
    // fall through
  }
  return null;
}

export function setDeviceCharacterVoice(characterId: string, voice: CharacterVoice | null): void {
  writeSaved(CHARACTER_VOICE_PREFIX + characterId, voice ? JSON.stringify(voice) : null);
}

/** The voice picked for a character, or null when none was picked (it then uses its gender's default). */
export function characterVoiceFor(characterId: string, saved: CharacterVoice | null | undefined): CharacterVoice | null {
  return onlyHosted(saved) ?? getDeviceCharacterVoice(characterId);
}

/** The voice that will actually be used: the picked one, else the default for the character's gender. */
export function effectiveVoice(character: { id: string;voice ? : CharacterVoice | null;gender ? : Gender }): CharacterVoice | null {
  return characterVoiceFor(character.id, character.voice) ?? defaultVoiceFor(character.gender);
}

/**
 * A small speed adjustment from how the character is described: calm, soft or serious characters read a touch
 * slower, playful or energetic ones a touch faster. It only changes speed, never pitch, and stays within a few
 * percent so it never sounds forced. The person's own speed setting still applies on top.
 */
export function deliveryFor(parts: { traits ? : string[];temperament ? : string;speakingStyle ? : string }): number {
  const text = `${(parts.traits ?? []).join(" ")} ${parts.temperament ?? ""} ${parts.speakingStyle ?? ""}`.toLowerCase();
  let delta = 0;
  if (/\b(calm|soft|gentle|soothing|serene|quiet|thoughtful|slow pace|measured)\b/.test(text)) delta -= 0.05;
  if (/\b(serious|stern|formal|solemn|grave)\b/.test(text)) delta -= 0.03;
  if (/\b(playful|energetic|bubbly|excited|lively|upbeat|quick pace|fast|cheerful|witty)\b/.test(text)) delta += 0.05;
  return Math.min(1.08, Math.max(0.92, 1 + delta));
}

/** Texting shorthand that voices read letter by letter. The spoken words mean the same as the written ones. */
const SPOKEN_FORMS: [RegExp, string][] = [
  [/\blol\b/gi, "haha"],
  [/\blmao\b/gi, "haha"],
  [/\bidk\b/gi, "I don't know"],
  [/\bomg\b/gi, "oh my god"],
  [/\btbh\b/gi, "to be honest"],
  [/\bngl\b/gi, "not gonna lie"],
  [/\bbtw\b/gi, "by the way"],
  [/\bimo\b/gi, "in my opinion"],
  [/\brn\b/gi, "right now"],
  [/\bsmh\b/gi, "shaking my head"],
  [/\bw\/o\b/gi, "without"],
  [/\bw\//gi, "with "],
  [/&/g, " and "],
];

/** Removes things that sound wrong read aloud: *actions*, code, markdown, links, emoji. Keeps paragraph breaks as newlines. */
function cleanKeepingBreaks(text: string, lang = "en"): string {
  let out = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/\*[^*]*\*/g, " ")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/[_`#>~|]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[‍️]/g, "");
  // These English spoken forms ("&" to "and", "idk" to "I don't know") must not be put into other languages.
  if (lang === "en")
    for (const [pattern, spoken] of SPOKEN_FORMS) out = out.replace(pattern, spoken);
  return out
    .replace(/([!?.])\1{2,}/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

/** The plain text that would be spoken. Kept for callers that only want the cleaned words. */
export function cleanForSpeech(text: string): string {
  return cleanKeepingBreaks(text).replace(/\s+/g, " ").trim();
}

const CHUNK_TARGET = 170;
const CHUNK_MAX = 220;

/** Splits a long sentence at commas and similar breaks so no piece runs past a safe length. */
function splitLong(sentence: string): string[] {
  if (sentence.length <= CHUNK_MAX) return [sentence];
  // No lookbehind here: older iPhones refuse to even load a file that contains one.
  const parts = sentence.replace(/([,;:])\s+/g, "$1\u0001").split("\u0001");
  const out: string[] = [];
  let current = "";
  for (const part of parts) {
    if (current && (current + " " + part).length > CHUNK_TARGET) {
      out.push(current);
      current = part;
    } else {
      current = current ? `${current} ${part}` : part;
    }
  }
  if (current) out.push(current);
  // A run with no break points at all: cut at spaces.
  return out.flatMap((piece) => {
    if (piece.length <= CHUNK_MAX) return [piece];
    const words = piece.split(" ");
    const cut: string[] = [];
    let line = "";
    for (const word of words) {
      if (line && (line + " " + word).length > CHUNK_TARGET) {
        cut.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) cut.push(line);
    return cut;
  });
}

/**
 * Groups the text into phrases to speak. Speaking whole sentences together, instead of one tiny piece at a time,
 * lets the voice carry its own rhythm and intonation across them, which is much less choppy. Each paragraph
 * starts a new piece, and no piece is long enough to be cut off by browsers that limit one utterance.
 */
export function speechChunks(text: string, lang = "en"): string[] {
  const chunks: string[] = [];
  for (const paragraph of cleanKeepingBreaks(text, lang).split("\n")) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    const sentences = (trimmed.match(/[^.!?…]+[.!?…]*/g) ?? [trimmed]).map((s) => s.trim()).filter(Boolean);
    let current = "";
    for (const sentence of sentences.flatMap(splitLong)) {
      if (current && (current + " " + sentence).length > CHUNK_TARGET) {
        chunks.push(current);
        current = sentence;
      } else {
        current = current ? `${current} ${sentence}` : sentence;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks;
}

// ---- Playing ----------------------------------------------------------------

/** Bumped on every new request so callbacks from stopped or replaced speech are ignored. */
let generation = 0;

// A reading is cut into a few big pieces, not many small ones: fewer requests and a more natural flow.
const SEGMENT_TARGET = 600;
const SEGMENT_LIMIT_TOTAL = 4000;

function groupSegments(chunks: string[]): string[] {
  const segments: string[] = [];
  let current = "";
  let total = 0;
  for (const chunk of chunks) {
    if (total + chunk.length > SEGMENT_LIMIT_TOTAL) break;
    total += chunk.length;
    if (current && current.length + 1 + chunk.length > SEGMENT_TARGET) {
      segments.push(current);
      current = chunk;
    } else current = current ? `${current} ${chunk}` : chunk;
  }
  if (current) segments.push(current);
  return segments;
}

export function stopSpeaking(): void {
  generation += 1;
  stopCartesia();
}

/** Why speech did not play. "language" means the text is in a language Cartesia does not list for speech. */
export type SpeechProblem = FailKind | "language" | "novoice";

export interface SpeakOptions {
  /** The voice to use. Anything that is not a Cartesia voice is ignored and the default voice is used. */
  voice ? : CharacterVoice | null;
  /** Speed multiplier from deliveryFor(). 1 means no change. */
  delivery ? : number;
}

/**
 * Speaks `text`. `onEnd` runs when it finishes, fails, or is replaced by newer speech (not when it is stopped).
 * `onProblem` runs first if it could not be played, with the reason.
 */
export function speakText(text: string, onEnd ? : () => void, onProblem ? : (reason: SpeechProblem) => void, options: SpeakOptions = {}): void {
  const chosen = onlyHosted(options.voice);
  if (!chosen) {
    stopSpeaking();
    onProblem?.("novoice");
    onEnd?.();
    return;
  }
  const lang = detectSpeechLanguage(text);
  const chunks = speechChunks(text, lang);
  if (chunks.length === 0) {
    onEnd?.();
    return;
  }
  if (!CARTESIA_LANGUAGES.has(lang)) {
    stopSpeaking();
    onProblem?.("language");
    onEnd?.();
    return;
  }
  
  const voice = chosen;
  // Inside the tap: lets iPhones play the audio that arrives a moment later.
  primeAudio();
  generation += 1;
  const request = generation;
  const segments = groupSegments(chunks);
  const speed = Math.round(Math.min(1.5, Math.max(0.6, options.delivery ?? 1)) * 100) / 100;
  
  void playSegments({ segments, voiceId: cartesiaIdFromUri(voice.uri), language: lang, speed, isCurrent: () => request === generation }).then((result) => {
    if (request !== generation) return;
    if (result.failed) onProblem?.(result.reason ?? "rejected");
    onEnd?.();
  });
}