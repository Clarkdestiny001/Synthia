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

/** Removes things that sound wrong read aloud: *actions*, markdown, emoji. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/\*[^*]*\*/g, " ")
    .replace(/[_`#>~]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;

  const english = voices.filter((voice) => voice.lang.toLowerCase().startsWith("en"));
  const pool = english.length > 0 ? english : voices;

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
  window.speechSynthesis.cancel();
}

/** Speaks `text`. `onEnd` runs when it finishes, fails, or is replaced. */
export function speakText(text: string, onEnd?: () => void): void {
  if (!isSpeechSupported) {
    onEnd?.();
    return;
  }

  const cleaned = cleanForSpeech(text);
  if (cleaned.length === 0) {
    onEnd?.();
    return;
  }

  window.speechSynthesis.cancel();
  generation += 1;
  const myGeneration = generation;

  // Some browsers cut off long utterances, so speak sentence by sentence.
  const sentences = (cleaned.match(/[^.!?…]+[.!?…]*/g) ?? [cleaned]).map((s) => s.trim()).filter(Boolean);
  const voice = pickVoice();

  sentences.forEach((sentence, index) => {
    const utterance = new SpeechSynthesisUtterance(sentence);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.rate = 1;
    utterance.pitch = 1;

    const isLast = index === sentences.length - 1;
    const finish = () => {
      if (myGeneration === generation) onEnd?.();
    };
    if (isLast) {
      utterance.onend = finish;
    }
    // An error on any sentence ends the whole reading.
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);
  });
}
