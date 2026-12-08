/**
 * Text-to-speech using the browser's own built-in voices (Web Speech API).
 * Free, no API key, no server calls, no usage limits. The voices differ per
 * device, so quality varies: iPhones and Macs usually sound good.
 *
 * This is the first voice step. Later it can be swapped for a server-side
 * voice service by replacing only this file; the screens call speakText()
 * and stopSpeaking() and don't care where the sound comes from.
 */

export const isSpeechSupported: boolean =
  typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

// ---- Saved voice choices ---------------------------------------------------
// Voices belong to the phone or computer, so these are saved on this device.

export type VoiceRate = "slow" | "normal" | "fast";

export const VOICE_RATES: { value: VoiceRate; label: string; rate: number }[] = [
  { value: "slow", label: "Slow", rate: 0.85 },
  { value: "normal", label: "Normal", rate: 1 },
  { value: "fast", label: "Fast", rate: 1.2 },
];

export const VOICE_RATE_KEY = "synthia-voice-rate";
export const VOICE_URI_KEY = "synthia-voice-uri";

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

/** The voice the person picked, or null for "device default". */
export function getPreferredVoiceUri(): string | null {
  return readSaved(VOICE_URI_KEY);
}

export function setPreferredVoiceUri(uri: string | null): void {
  writeSaved(VOICE_URI_KEY, uri);
}

export interface VoiceChoice {
  uri: string;
  name: string;
  lang: string;
}

/** The voices on this device worth offering: no novelty voices, English first, then by name. */
export function listVoiceChoices(): VoiceChoice[] {
  if (!isSpeechSupported) return [];
  try {
    return window.speechSynthesis
      .getVoices()
      .filter((voice) => !NOVELTY.test(voice.name))
      .map((voice) => ({ uri: voice.voiceURI, name: voice.name, lang: voice.lang }))
      .sort((a, b) => {
        const ae = a.lang.toLowerCase().startsWith("en") ? 0 : 1;
        const be = b.lang.toLowerCase().startsWith("en") ? 0 : 1;
        return ae - be || a.name.localeCompare(b.name);
      });
  } catch {
    return [];
  }
}

/** Calls back when the device finishes loading its voices. Returns a function that stops listening. */
export function onVoicesChanged(callback: () => void): () => void {
  if (!isSpeechSupported) return () => {};
  const synth = window.speechSynthesis;
  try {
    synth.addEventListener("voiceschanged", callback);
    return () => synth.removeEventListener("voiceschanged", callback);
  } catch {
    return () => {};
  }
}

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

/** Removes things that sound wrong read aloud: *actions*, code, markdown, emoji. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\*[^*]*\*/g, " ")
    .replace(/[_`#>~]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[‍️]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Novelty voices on iPhone and Mac (robots, bells, whispers). They sound silly or fail. */
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|eloquence/i;

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;

  const chosen = getPreferredVoiceUri();
  if (chosen) {
    const saved = voices.find((voice) => voice.voiceURI === chosen);
    if (saved) return saved;
  }

  const english = voices.filter((voice) => voice.lang.toLowerCase().startsWith("en") && !NOVELTY.test(voice.name));
  const pool = english.length > 0 ? english : voices.filter((voice) => !NOVELTY.test(voice.name));
  if (pool.length === 0) return null;

  return (
    pool.find((voice) => /natural|enhanced|premium|neural/i.test(voice.name)) ??
    pool.find((voice) => voice.default) ??
    pool[0]
  );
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
  if (!isSpeechSupported) return;
  generation += 1;
  queued = [];
  window.speechSynthesis.cancel();
}

/**
 * Speaks `text`. `onEnd` runs when it finishes, fails, or is replaced.
 * `onProblem` runs first if nothing was heard, so the screen can explain.
 */
export function speakText(text: string, onEnd?: () => void, onProblem?: () => void): void {
  if (!isSpeechSupported) {
    onEnd?.();
    return;
  }

  const cleaned = cleanForSpeech(text);
  if (cleaned.length === 0) {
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
    if (request === generation) read(cleaned, true, onEnd, onProblem);
  };
  if (busy) window.setTimeout(begin, 120);
  else begin();
}

function read(cleaned: string, useVoice: boolean, onEnd?: () => void, onProblem?: () => void): void {
  const synth = window.speechSynthesis;
  const mine = generation;

  try {
    // A paused queue (it happens after switching apps) never plays until resumed.
    synth.resume();
  } catch {
    // ignore
  }

  // Some browsers cut off long utterances, so speak sentence by sentence.
  const sentences = (cleaned.match(/[^.!?…]+[.!?…]*/g) ?? [cleaned]).map((s) => s.trim()).filter(Boolean);
  const voice = useVoice ? pickVoice() : null;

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

  sentences.forEach((sentence, index) => {
    const utterance = new SpeechSynthesisUtterance(sentence);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.rate = VOICE_RATES.find((item) => item.value === getVoiceRate())?.rate ?? 1;
    utterance.pitch = 1;
    utterance.volume = 1;

    utterance.onstart = () => {
      started = true;
      window.clearTimeout(watchdog);
    };
    if (index === sentences.length - 1) utterance.onend = finish;
    utterance.onerror = (event) => {
      const reason = (event as SpeechSynthesisErrorEvent).error;
      if (reason === "canceled" || reason === "interrupted") {
        finish();
        return;
      }
      // The chosen voice failed before anything played: try once with the device default.
      if (voice && !started && mine === generation) {
        window.clearTimeout(watchdog);
        finished = true;
        synth.cancel();
        generation += 1;
        const next = generation;
        window.setTimeout(() => {
          if (next === generation) read(cleaned, false, onEnd, onProblem);
        }, 120);
        return;
      }
      finish();
    };

    queued.push(utterance);
    synth.speak(utterance);
  });
}
