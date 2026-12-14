/**
 * Plays speech made by the server's /api/speech (Cartesia). The browser never sees the API key.
 *
 * One shared audio element plays everything, so two voices can never talk over each other, and "stop" is instant.
 * iPhones only allow sound that starts from a tap, and the audio here arrives after a network wait. So the first
 * thing done inside the tap is to start the shared element on a silent clip; after that the element is allowed to
 * play the real audio when it arrives.
 */

import { supabase } from "../lib/supabase";

const ENDPOINT = "/api/speech";

// ---- Is the server set up? -------------------------------------------------

let configured: boolean | null = null;
let loading: Promise < boolean > | null = null;
const listeners = new Set < () => void > ();

/** null until the answer arrives (one tiny request, made the first time a voice list is shown). */
export function cartesiaConfigured(): boolean | null {
  return configured;
}

export function loadCartesiaConfig(): Promise < boolean > {
  if (configured !== null) return Promise.resolve(configured);
  if (!loading) {
    loading = fetch(ENDPOINT)
      .then((response) => (response.ok ? (response.json() as Promise < { configured ? : unknown } > ) : { configured: false }))
      .then((data) => data.configured === true)
      .catch(() => false)
      .then((value) => {
        configured = value;
        listeners.forEach((listener) => listener());
        return value;
      });
  }
  return loading;
}

export function onCartesiaConfig(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

// ---- Asking for audio ------------------------------------------------------

type FailKind = "auth" | "credits" | "limit" | "unavailable" | "rejected" | "network";

class SpeechError extends Error {
  constructor(public kind: FailKind) {
    super(kind);
  }
}

// After a failure that will repeat (no credits, rate limit, no key, signed out) skip the service for a short while
// instead of asking again for every message. The device voice is used meanwhile.
let pausedUntil = 0;
export function cartesiaPaused(): boolean {
  return Date.now() < pausedUntil;
}

const CACHE_LIMIT = 24;
const cache = new Map < string,
  Blob > ();

let controller: AbortController | null = null;

async function fetchAudio(text: string, voiceId: string, language: string, speed: number, signal: AbortSignal): Promise < Blob > {
  const key = `${voiceId}|${language}|${speed}|${text}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit); // most recently used goes last
    return hit;
  }
  
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new SpeechError("auth");
  
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ text, voiceId, language, speed }),
      signal,
    });
  } catch (error) {
    if ((error as { name ? : string })?.name === "AbortError") throw error;
    throw new SpeechError("network");
  }
  
  if (!response.ok) {
    if (response.status === 401) throw new SpeechError("auth");
    if (response.status === 402) throw new SpeechError("credits");
    if (response.status === 429) throw new SpeechError("limit");
    if (response.status === 503) throw new SpeechError("unavailable");
    throw new SpeechError("rejected");
  }
  const blob = await response.blob();
  if (!blob.type.startsWith("audio/") || blob.size === 0) throw new SpeechError("rejected");
  
  cache.set(key, blob);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  return blob;
}

// ---- Playing ---------------------------------------------------------------

// A silent, empty WAV file. Playing it inside the tap is what unlocks the element on iPhones.
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

let element: HTMLAudioElement | null = null;
let unlocked = false;
let release: (() => void) | null = null;

function audio(): HTMLAudioElement {
  if (!element) {
    element = new Audio();
    element.preload = "auto";
    element.setAttribute("playsinline", "");
  }
  return element;
}

/** Call this synchronously inside the tap that starts speech. */
export function primeAudio(): void {
  if (typeof Audio === "undefined" || unlocked) return;
  try {
    const el = audio();
    el.src = SILENT;
    const started = el.play();
    unlocked = true;
    started?.catch(() => {
      unlocked = false;
    });
  } catch {
    // Not unlocked; the real play below will report the problem and the device voice takes over.
  }
}

function playBlob(blob: Blob): Promise < void > {
  return new Promise((resolve, reject) => {
    const el = audio();
    const url = URL.createObjectURL(blob);
    const done = () => {
      el.onended = null;
      el.onerror = null;
      release = null;
      URL.revokeObjectURL(url);
    };
    release = () => {
      done();
      resolve();
    };
    el.onended = () => {
      done();
      resolve();
    };
    el.onerror = () => {
      done();
      reject(new SpeechError("rejected"));
    };
    el.src = url;
    el.play().catch((error) => {
      done();
      reject(error);
    });
  });
}

/** Stops the sound and cancels anything still being fetched. Safe to call at any time. */
export function stopCartesia(): void {
  controller?.abort();
  controller = null;
  const finish = release;
  release = null;
  try {
    element?.pause();
  } catch {
    // ignore
  }
  finish?.();
}

export interface SegmentRun {
  segments: string[];
  voiceId: string;
  language: string;
  speed: number;
  /** False as soon as the speech was stopped or replaced. */
  isCurrent: () => boolean;
}

/**
 * Speaks the segments in order. The next one is fetched while the current one plays, so there is no gap.
 * Returns how many were fully spoken and whether it stopped because something went wrong (the caller then
 * reads the rest with the device voice).
 */
export async function playSegments(run: SegmentRun): Promise < { played: number;failed: boolean } > {
  stopCartesia();
  const own = new AbortController();
  controller = own;
  let played = 0;
  try {
    const request = (index: number) => fetchAudio(run.segments[index], run.voiceId, run.language, run.speed, own.signal);
    let next = request(0);
    for (let index = 0; index < run.segments.length; index += 1) {
      const blob = await next;
      if (!run.isCurrent() || own.signal.aborted) return { played, failed: false };
      next = index + 1 < run.segments.length ? request(index + 1) : Promise.resolve(blob);
      next.catch(() => {}); // a failure is handled when it is awaited; this only avoids a stray warning
      await playBlob(blob);
      if (!run.isCurrent() || own.signal.aborted) return { played, failed: false };
      played += 1;
    }
    return { played, failed: false };
  } catch (error) {
    if ((error as { name ? : string })?.name === "AbortError" || !run.isCurrent()) return { played, failed: false };
    const kind = error instanceof SpeechError ? error.kind : "rejected";
    if (kind === "auth" || kind === "credits" || kind === "unavailable") pausedUntil = Date.now() + 60_000;
    else if (kind === "limit") pausedUntil = Date.now() + 30_000;
    return { played, failed: true };
  } finally {
    if (controller === own) controller = null;
  }
}