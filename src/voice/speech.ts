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
    utterance.rate = 1;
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
