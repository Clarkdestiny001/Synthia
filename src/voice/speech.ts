/**
 * Text-to-speech using the voices built into the phone or computer (Web Speech API).
 * Free, no API key, no server calls, no usage limits.
 *
 * What decides how natural it sounds: the voice itself. This API only plays voices the device already has, and
 * it cannot create a new one, so a voice that sounds robotic here is robotic because the device ships a basic
 * "compact" voice. What this file can improve is everything around the voice: choosing a better one, reading in
 * whole phrases instead of tiny pieces, fixing text that is awkward to hear, and a gentle, character fitting pace.
 * It never bends pitch to fake a different person.
 *
 * Which voice is used, in order: the character's own voice, then the person's global choice (Profile > Voice),
 * then the best voice this device offers. The screens call speakText() and stopSpeaking() and don't care where
 * the sound comes from, so a hosted voice service can replace this file later.
 */

import { getLanguage, tr } from "../i18n";
import { sameVoice, type CharacterVoice } from "./voiceTypes";
import { CARTESIA_LANGUAGES, CARTESIA_VOICES, cartesiaIdFromUri, cartesiaUri, findCartesiaVoice, isCartesiaUri } from "./cartesiaVoices";
import { cartesiaConfigured, cartesiaPaused, loadCartesiaConfig, onCartesiaConfig, playSegments, primeAudio, stopCartesia } from "./cartesia";
import { detectSpeechLanguage } from "./detectLanguage";

export { sameVoice };
export type { CharacterVoice };

export const isSpeechSupported: boolean =
  typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

// ---- Saved voice choices ---------------------------------------------------
// Voices belong to the phone or computer, so these choices are saved on this device.

export type VoiceRate = "slow" | "normal" | "fast";

export const VOICE_RATES: { value: VoiceRate; label: string; rate: number }[] = [
  { value: "slow", get label() { return tr("voice.rate.slow"); }, rate: 0.85 },
  { value: "normal", get label() { return tr("voice.rate.normal"); }, rate: 1 },
  { value: "fast", get label() { return tr("voice.rate.fast"); }, rate: 1.2 },
];

export const VOICE_RATE_KEY = "synthia-voice-rate";
export const VOICE_URI_KEY = "synthia-voice-uri";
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

export function parseVoiceRate(raw: unknown): VoiceRate {
  return VOICE_RATES.some((item) => item.value === raw) ? (raw as VoiceRate) : "normal";
}

export function getVoiceRate(): VoiceRate {
  return parseVoiceRate(readSaved(VOICE_RATE_KEY));
}

export function setVoiceRate(rate: VoiceRate): void {
  writeSaved(VOICE_RATE_KEY, rate);
}

/** The global voice the person picked, or null for "device default". */
export function getPreferredVoiceUri(): string | null {
  return readSaved(VOICE_URI_KEY);
}

export function setPreferredVoiceUri(uri: string | null): void {
  writeSaved(VOICE_URI_KEY, uri);
}

/**
 * A voice picked on this device for a character the person does not own (a public character or Synthia). Owners
 * save the voice on the character itself; this is only for the rest, and it never touches anyone else's choice.
 */
export function getDeviceCharacterVoice(characterId: string): CharacterVoice | null {
  const raw = readSaved(CHARACTER_VOICE_PREFIX + characterId);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CharacterVoice>;
    if (parsed && typeof parsed.uri === "string" && parsed.uri) {
      return { uri: parsed.uri, name: typeof parsed.name === "string" ? parsed.name : parsed.uri, lang: typeof parsed.lang === "string" ? parsed.lang : "" };
    }
  } catch {
    // fall through
  }
  return null;
}

export function setDeviceCharacterVoice(characterId: string, voice: CharacterVoice | null): void {
  writeSaved(CHARACTER_VOICE_PREFIX + characterId, voice ? JSON.stringify(voice) : null);
}

/** The voice a character should use: the one saved on the character, else one chosen on this device for it. */
export function characterVoiceFor(characterId: string, saved: CharacterVoice | null | undefined): CharacterVoice | null {
  return saved ?? getDeviceCharacterVoice(characterId);
}

// ---- Describing real device voices ----------------------------------------

export type VoiceQuality = "premium" | "enhanced" | "standard";

export interface VoiceChoice {
  uri: string;
  name: string;
  lang: string;
  /** "English (United Kingdom)" style label built from the voice's own language tag. */
  accent: string;
  /** Language only, for grouping: "English". */
  language: string;
  /** A best guess from the voice's name: premium and enhanced ones are the natural sounding downloads. */
  quality: VoiceQuality;
  /** Only set for well known named voices. The speech API itself does not report a voice's gender. */
  feel: "masculine" | "feminine" | null;
}

/** Novelty voices on iPhone and Mac (robots, bells, whispers). They sound silly or fail. */
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|eloquence/i;

const MASCULINE = /\b(daniel|arthur|aaron|alex|gordon|oliver|rishi|reed|eddy|evan|nathan|tom|lee|jorge|diego|thomas|guy|ryan|davis|christopher|eric|roger|steffan|david|mark|george|james|richard|liam|abeo|prabhat|ravi|hemant|rocko|grandpa)\b/i;
const FEMININE = /\b(samantha|karen|moira|tessa|fiona|serena|martha|nicky|allison|ava|susan|victoria|zoe|kate|catherine|sandy|shelley|flo|grandma|aria|jenny|sonia|libby|natasha|zira|hazel|emma|michelle|ana|ezinne|neerja|heera|veena|joana|paulina|monica|amelie|sara)\b/i;

function qualityOf(voice: SpeechSynthesisVoice): VoiceQuality {
  const name = voice.name;
  if (/premium|\(natural\)|neural|online \(natural\)/i.test(name)) return "premium";
  if (/enhanced|siri|\bnatural\b/i.test(name)) return "enhanced";
  return "standard";
}

function regionNames(): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([getLanguage()], { type: "region" });
  } catch {
    return null;
  }
}

function languageNames(): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([getLanguage()], { type: "language" });
  } catch {
    return null;
  }
}

function describeLang(lang: string): { accent: string; language: string } {
  const tag = lang.replace("_", "-");
  const [base, region] = tag.split("-");
  let language = base || lang;
  let accent = language;
  try {
    language = languageNames()?.of(base) ?? base;
    const place = region ? regionNames()?.of(region.toUpperCase()) : undefined;
    accent = place ? `${language} (${place})` : language;
  } catch {
    accent = tag;
  }
  return { accent, language };
}

function toChoice(voice: SpeechSynthesisVoice): VoiceChoice {
  const { accent, language } = describeLang(voice.lang);
  const feel = MASCULINE.test(voice.name) ? "masculine" : FEMININE.test(voice.name) ? "feminine" : null;
  return { uri: voice.voiceURI, name: voice.name, lang: voice.lang, accent, language, quality: qualityOf(voice), feel };
}

const QUALITY_ORDER: Record<VoiceQuality, number> = { premium: 0, enhanced: 1, standard: 2 };

/** The voices on this device worth offering: no novelty voices, English first, best quality first, then by name. */
export function listVoiceChoices(): VoiceChoice[] {
  if (!isSpeechSupported) return [];
  void loadCartesiaConfig();
  const hosted: VoiceChoice[] =
    cartesiaConfigured() === true
      ? CARTESIA_VOICES.map((voice) => {
          const { accent, language } = describeLang(voice.lang);
          return { uri: cartesiaUri(voice.id), name: voice.name, lang: voice.lang, accent, language, quality: "premium", feel: voice.feel };
        })
      : [];
  try {
    return hosted.concat(window.speechSynthesis
      .getVoices()
      .filter((voice) => !NOVELTY.test(voice.name))
      .map(toChoice)
      .sort((a, b) => {
        const ae = a.lang.toLowerCase().startsWith("en") ? 0 : 1;
        const be = b.lang.toLowerCase().startsWith("en") ? 0 : 1;
        return ae - be || QUALITY_ORDER[a.quality] - QUALITY_ORDER[b.quality] || a.name.localeCompare(b.name);
      }));
  } catch {
    return hosted;
  }
}

/** Calls back when the device finishes loading its voices. Returns a function that stops listening. */
export function onVoicesChanged(callback: () => void): () => void {
  if (!isSpeechSupported) return () => {};
  const synth = window.speechSynthesis;
  const stopHosted = onCartesiaConfig(callback);
  try {
    synth.addEventListener("voiceschanged", callback);
    return () => {
      stopHosted();
      synth.removeEventListener("voiceschanged", callback);
    };
  } catch {
    return stopHosted;
  }
}

export function toCharacterVoice(choice: VoiceChoice): CharacterVoice {
  return { uri: choice.uri, name: choice.name, lang: choice.lang };
}

/** The device voice that matches a saved one: same id, or failing that the same name and language. Null if absent. */
export function findDeviceVoice(saved: CharacterVoice): SpeechSynthesisVoice | null {
  if (!isSpeechSupported) return null;
  try {
    const voices = window.speechSynthesis.getVoices();
    return (
      voices.find((voice) => voice.voiceURI === saved.uri) ??
      voices.find((voice) => voice.name === saved.name && (!saved.lang || voice.lang === saved.lang)) ??
      null
    );
  } catch {
    return null;
  }
}

/** Whether a saved voice can be played on this device right now. */
export function isVoiceAvailable(saved: CharacterVoice): boolean {
  if (isCartesiaUri(saved.uri)) return findCartesiaVoice(saved.uri) !== null;
  return findDeviceVoice(saved) !== null;
}

// ---- Pace that suits the character ----------------------------------------

/**
 * A small speed adjustment from how the character is described: calm, soft or serious characters read a touch
 * slower, playful or energetic ones a touch faster. It only changes speed, never pitch, and stays within a few
 * percent so it never sounds forced. The person's own speed setting still applies on top.
 */
export function deliveryFor(parts: { traits?: string[]; temperament?: string; speakingStyle?: string }): number {
  const text = `${(parts.traits ?? []).join(" ")} ${parts.temperament ?? ""} ${parts.speakingStyle ?? ""}`.toLowerCase();
  let delta = 0;
  if (/\b(calm|soft|gentle|soothing|serene|quiet|thoughtful|slow pace|measured)\b/.test(text)) delta -= 0.05;
  if (/\b(serious|stern|formal|solemn|grave)\b/.test(text)) delta -= 0.03;
  if (/\b(playful|energetic|bubbly|excited|lively|upbeat|quick pace|fast|cheerful|witty)\b/.test(text)) delta += 0.05;
  return Math.min(1.08, Math.max(0.92, 1 + delta));
}

// ---- Preparing text to be heard --------------------------------------------

/** Bumped on every new request so callbacks from cancelled speech are ignored. */
let generation = 0;

/**
 * Browsers can throw away an utterance that nothing points to while it is
 * still queued, which makes speech silently never start. Keeping them in a
 * list until the reading ends prevents that.
 */
let queued: SpeechSynthesisUtterance[] = [];

// Voices load a moment after the page opens. Asking early gets them ready.
if (isSpeechSupported) {
  try {
    window.speechSynthesis.getVoices();
  } catch {
    // Speech is a bonus feature; never let it break the page.
  }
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
  if (lang === "en") for (const [pattern, spoken] of SPOKEN_FORMS) out = out.replace(pattern, spoken);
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

// ---- Choosing and playing a voice ------------------------------------------

function autoVoice(voices: SpeechSynthesisVoice[], lang = "en"): SpeechSynthesisVoice | null {
  // Text in another language is best read by a device voice for that language, if the device has one.
  if (lang !== "en") {
    const match = voices
      .filter((voice) => voice.lang.toLowerCase().replace("_", "-").split("-")[0] === lang && !NOVELTY.test(voice.name))
      .sort((a, b) => QUALITY_ORDER[qualityOf(a)] - QUALITY_ORDER[qualityOf(b)]);
    if (match.length > 0) return match[0];
  }
  const english = voices.filter((voice) => voice.lang.toLowerCase().startsWith("en") && !NOVELTY.test(voice.name));
  const pool = english.length > 0 ? english : voices.filter((voice) => !NOVELTY.test(voice.name));
  if (pool.length === 0) return null;
  const ranked = [...pool].sort((a, b) => QUALITY_ORDER[qualityOf(a)] - QUALITY_ORDER[qualityOf(b)]);
  const best = ranked[0];
  if (qualityOf(best) !== "standard") return best;
  return pool.find((voice) => voice.default) ?? pool[0];
}

export type VoiceSource = "character" | "global" | "auto";

/** The voice that will be used, and why: the character's own, the person's global one, or the device's best. */
export function resolveVoice(characterVoice?: CharacterVoice | null, lang = "en"): { voice: SpeechSynthesisVoice | null; source: VoiceSource } {
  if (!isSpeechSupported) return { voice: null, source: "auto" };
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return { voice: null, source: "auto" };

  if (characterVoice) {
    const own = findDeviceVoice(characterVoice);
    if (own) return { voice: own, source: "character" };
  }
  const chosen = getPreferredVoiceUri();
  if (chosen) {
    const saved = voices.find((voice) => voice.voiceURI === chosen);
    if (saved) return { voice: saved, source: "global" };
  }
  return { voice: autoVoice(voices, lang), source: "auto" };
}

/**
 * iPhones only allow speech that starts from a tap. Calling this inside a tap
 * handler (like pressing Send) unlocks speech for the replies that arrive later.
 */
export function unlockSpeech(): void {
  if (!isSpeechSupported) return;
  try {
    const silent = new SpeechSynthesisUtterance(" ");
    silent.volume = 0;
    window.speechSynthesis.speak(silent);
  } catch {
    // Speech is a bonus feature; never let it break chat.
  }
}

export function stopSpeaking(): void {
  generation += 1;
  stopCartesia();
  if (!isSpeechSupported) return;
  queued = [];
  window.speechSynthesis.cancel();
}

export interface SpeakOptions {
  /** The character's own voice. Falls back to the global voice, then the device's best, if it is not on this device. */
  voice?: CharacterVoice | null;
  /** Speed multiplier from deliveryFor(). 1 means no change. */
  delivery?: number;
  /** Play exactly this voice and nothing else (used by previews). Reports a problem instead of switching voice. */
  exact?: boolean;
  /** Set by speakText from the text itself. Not for callers. */
  lang?: string;
}

/**
 * Speaks `text`. `onEnd` runs when it finishes, fails, or is replaced.
 * `onProblem` runs first if nothing was heard, so the screen can explain.
 */
export function speakText(text: string, onEnd?: () => void, onProblem?: () => void, options: SpeakOptions = {}): void {
  // The language comes from the words being spoken, never from the app or phone language.
  const lang = detectSpeechLanguage(text);
  const hosted = pickHostedVoice(options, lang);
  options = { ...options, lang };

  if (hosted) {
    speakHosted(text, hosted, lang, onEnd, onProblem, options);
    return;
  }
  stopCartesia();

  if (!isSpeechSupported) {
    onEnd?.();
    return;
  }

  const chunks = speechChunks(text, lang);
  if (chunks.length === 0) {
    onEnd?.();
    return;
  }

  const synth = window.speechSynthesis;
  // Cancelling and speaking in the same instant makes iPhones stay silent, so
  // only cancel when something is really playing, and give it a moment.
  const busy = synth.speaking || synth.pending;
  generation += 1;
  const request = generation;
  if (busy) synth.cancel();

  const begin = () => {
    if (request === generation) read(chunks, true, options, onEnd, onProblem);
  };
  if (busy) window.setTimeout(begin, 120);
  else begin();
}

/**
 * Whether this request should be spoken by a hosted voice. Same order as always: the character's own voice, then the
 * person's global voice, then the device. A hosted voice is skipped when the text is in a language it cannot speak
 * or the service is paused after a failure; the device voice reads it instead.
 */
function pickHostedVoice(options: SpeakOptions, lang: string): string | null {
  if (!CARTESIA_LANGUAGES.has(lang) || cartesiaPaused()) return null;
  const own = options.voice;
  if (own && isCartesiaUri(own.uri)) return findCartesiaVoice(own.uri) ? cartesiaIdFromUri(own.uri) : null;
  if (options.exact) return null;
  if (own && findDeviceVoice(own)) return null;
  const global = getPreferredVoiceUri();
  if (global && isCartesiaUri(global) && findCartesiaVoice(global)) return cartesiaIdFromUri(global);
  return null;
}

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

function speakHosted(text: string, voiceId: string, lang: string, onEnd: (() => void) | undefined, onProblem: (() => void) | undefined, options: SpeakOptions): void {
  const chunks = speechChunks(text, lang);
  if (chunks.length === 0) {
    onEnd?.();
    return;
  }
  // Inside the tap: lets iPhones play the audio that arrives a moment later.
  primeAudio();
  generation += 1;
  const request = generation;
  if (isSpeechSupported) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  const segments = groupSegments(chunks);
  const baseRate = VOICE_RATES.find((item) => item.value === getVoiceRate())?.rate ?? 1;
  const speed = Math.round(Math.min(1.5, Math.max(0.6, baseRate * (options.delivery ?? 1))) * 100) / 100;

  void playSegments({ segments, voiceId, language: lang, speed, isCurrent: () => request === generation }).then((result) => {
    if (request !== generation) return;
    if (!result.failed) {
      onEnd?.();
      return;
    }
    // The hosted voice failed. A preview must not quietly play a different voice, so it reports the problem.
    if (options.exact || !isSpeechSupported) {
      onProblem?.();
      onEnd?.();
      return;
    }
    const rest = speechChunks(segments.slice(result.played).join("\n"), lang);
    if (rest.length === 0) {
      onEnd?.();
      return;
    }
    const own = options.voice && !isCartesiaUri(options.voice.uri) ? options.voice : null;
    read(rest, true, { ...options, voice: own }, onEnd, onProblem);
  });
}

function read(chunks: string[], useVoice: boolean, options: SpeakOptions, onEnd?: () => void, onProblem?: () => void): void {
  const synth = window.speechSynthesis;
  const mine = generation;

  try {
    // A paused queue (it happens after switching apps) never plays until resumed.
    synth.resume();
  } catch {
    // ignore
  }

  let voice: SpeechSynthesisVoice | null = null;
  if (useVoice) {
    if (options.exact && options.voice) {
      voice = findDeviceVoice(options.voice);
      if (!voice) {
        onProblem?.();
        onEnd?.();
        return;
      }
    } else {
      voice = resolveVoice(options.voice, options.lang).voice;
    }
  }
  const baseRate = VOICE_RATES.find((item) => item.value === getVoiceRate())?.rate ?? 1;
  const rate = Math.min(2, Math.max(0.5, baseRate * (options.delivery ?? 1)));

  let started = false;
  let finished = false;
  let watchdog: number | undefined;
  queued = [];

  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(watchdog);
    if (mine === generation) {
      queued = [];
      onEnd?.();
    }
  };

  // Nothing started after a few seconds: give up and tell the screen why.
  watchdog = window.setTimeout(() => {
    if (started || finished || mine !== generation) return;
    synth.cancel();
    onProblem?.();
    finish();
  }, 4500);

  chunks.forEach((chunk, index) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else if (options.lang) {
      utterance.lang = options.lang;
    }
    utterance.rate = rate;
    utterance.pitch = 1; // never bent: pitch changes do not make a different person, they make a worse recording
    utterance.volume = 1;

    utterance.onstart = () => {
      started = true;
      window.clearTimeout(watchdog);
    };
    if (index === chunks.length - 1) utterance.onend = finish;
    utterance.onerror = (event) => {
      const reason = (event as SpeechSynthesisErrorEvent).error;
      if (reason === "canceled" || reason === "interrupted") {
        finish();
        return;
      }
      // The chosen voice failed before anything played: try once with the device default.
      if (voice && !started && mine === generation && !options.exact) {
        window.clearTimeout(watchdog);
        finished = true;
        synth.cancel();
        generation += 1;
        const next = generation;
        window.setTimeout(() => {
          if (next === generation) read(chunks, false, options, onEnd, onProblem);
        }, 120);
        return;
      }
      finish();
    };

    queued.push(utterance);
    synth.speak(utterance);
  });
}
