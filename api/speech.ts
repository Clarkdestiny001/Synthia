// Text to speech for "read aloud" in chats, using Cartesia. Edge runtime.
//
// Needs one server variable: CARTESIA_API_KEY (never sent to the browser).
// Optional: CARTESIA_MODEL (default sonic-3.6), CARTESIA_VERSION (default 2026-08-14, the API version header).
//
// GET  -> { configured: boolean }  (no call to Cartesia, no secrets)
// POST -> { text, voiceId, language?, speed? } with the person's Supabase token -> audio/mpeg bytes
//
// Nothing the person said or heard is logged here. Only a status code is, when Cartesia fails.

import { requireEligible, providerPermitted } from "./_lib/policy";
import { trackUsage } from "./_lib/usage";
import { TIMEOUTS, fetchAuthUser, classifyStatus, classifyThrown, logAttempt, parseRetryAfter } from "./_lib/providerCall";

export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

const ENDPOINT = "https://api.cartesia.ai/tts/bytes";
const DEFAULT_MODEL = "sonic-3.6";
const DEFAULT_VERSION = "2026-08-14";
const MAX_TEXT = 1000;
const VOICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Language codes Cartesia lists for its current models. Anything else is refused so the app can use the device voice.
const LANGUAGES = new Set(
  (
    "en fr de es pt zh ja hi it ko nl pl ru sv tr tl bg ro ar cs el fi hr ms sk da ta uk hu no vi bn th he ka id te gu kn ml mr pa or ur"
  ).split(" ")
);

function json(body: unknown, status = 200, extra ? : Record < string, string > ): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...(extra ?? {}) } });
}

async function verifyUser(req: Request): Promise < string | null > {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const user = await fetchAuthUser(SUPABASE_URL, SUPABASE_ANON_KEY, match[1], req.signal);
  return user ? user.id : null;
}

/**
 * Passes the audio on while a time limit still covers it. The limit stops the upstream request, so a stalled provider
 * cannot hold the connection open, and it is cleared the moment the audio ends or the person leaves.
 */
function guardedAudio(upstream: Response, controller: AbortController, capMs: number): ReadableStream < Uint8Array > {
  const reader = (upstream.body as ReadableStream < Uint8Array > ).getReader();
  const cap = setTimeout(() => controller.abort(), capMs);
  return new ReadableStream < Uint8Array > ({
    async pull(out) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          clearTimeout(cap);
          out.close();
        } else if (value) {
          out.enqueue(value);
        }
      } catch (error) {
        clearTimeout(cap);
        out.error(error);
      }
    },
    cancel(reason) {
      clearTimeout(cap);
      controller.abort();
      return reader.cancel(reason).catch(() => undefined);
    },
  });
}

export interface SpeechRequest {
  text: string;
  voiceId: string;
  language ? : string;
  speed: number;
}

/** Checks a request body. Returns the cleaned request, or null when anything is missing or out of range. Exported for tests. */
export function parseSpeechRequest(body: unknown): SpeechRequest | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record < string,
    unknown > ;
  const text = typeof b.text === "string" ? b.text.replace(/\s+/g, " ").trim() : "";
  if (!text || text.length > MAX_TEXT) return null;
  if (typeof b.voiceId !== "string" || !VOICE_ID.test(b.voiceId)) return null;
  let language: string | undefined;
  if (b.language !== undefined) {
    if (typeof b.language !== "string" || !LANGUAGES.has(b.language)) return null;
    language = b.language;
  }
  let speed = 1;
  if (b.speed !== undefined) {
    if (typeof b.speed !== "number" || !Number.isFinite(b.speed)) return null;
    speed = Math.min(1.5, Math.max(0.6, b.speed));
  }
  return { text, voiceId: b.voiceId, language, speed };
}

/** Turns Cartesia's status code into one of our own error names. Exported for tests. */
export function providerError(status: number): { error: string;status: number } {
  if (status === 401 || status === 403) return { error: "provider_auth", status: 502 };
  if (status === 402) return { error: "credits", status: 402 };
  if (status === 429) return { error: "rate_limited", status: 429 };
  if (status === 400 || status === 422) return { error: "provider_rejected", status: 502 };
  return { error: "provider_error", status: 502 };
}

export default async function handler(req: Request): Promise < Response > {
  const key = process.env.CARTESIA_API_KEY;
  if (req.method === "GET") return json({ configured: Boolean(key) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  
  const requestStartedAt = Date.now();
  try {
    const userId = await verifyUser(req);
    if (!userId) return json({ error: "unauthorized" }, 401);
    const gate = await requireEligible(req, userId, "voice", "voice");
    if (!gate.ok) return gate.response;
    if (!providerPermitted(gate.policy, "cartesia")) return json({ error: "age_policy", decision: "provider_restricted" }, 403);
    if (!key) return json({ error: "not_configured" }, 503);
    
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json({ error: "invalid_request" }, 400);
    }
    const request = parseSpeechRequest(body);
    if (!request) return json({ error: "invalid_request" }, 400);
    // Counts the characters for billing (shadow mode: it only records, it never limits). Never waits, never fails the audio.
    trackUsage(userId, "voice", request.text.length);
    
    // One call, no repeat: it is started by a tap, billed per character, and a Free plan answers a busy moment with an
    // immediate 429 that a repeat would only hit again. The person can tap again.
    // The wait for the provider's first answer is measured from the START of the request, because Vercel wants the first
    // byte within 25 seconds and sign-in and policy checks already used some of that. Once the audio starts, it gets a
    // separate, longer limit. Both end early if the person leaves, and no timer is left running either way.
    const model = process.env.CARTESIA_MODEL || DEFAULT_MODEL;
    const began = Date.now();
    const headerMs = Math.min(TIMEOUTS.voice, TIMEOUTS.firstByteMs - (began - requestStartedAt));
    if (headerMs < TIMEOUTS.minProviderMs) {
      logAttempt({ feature: "voice", provider: "cartesia", model, attempt: 0, status: null, durationMs: 0, outcome: "timeout", next: "none", reason: "no_time_left" });
      return json({ error: "provider_unreachable" }, 504);
    }
    const audioController = new AbortController();
    const onLeave = () => audioController.abort();
    if (req.signal) {
      if (req.signal.aborted) audioController.abort();
      else req.signal.addEventListener("abort", onLeave, { once: true });
    }
    const headerTimer = setTimeout(() => audioController.abort(), headerMs);
    let upstream: Response;
    try {
      upstream = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "cartesia-version": process.env.CARTESIA_VERSION || DEFAULT_VERSION,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model_id: model,
          transcript: request.text,
          voice: { id: request.voiceId },
          ...(request.language ? { language: request.language } : {}),
          output_format: { container: "mp3", sample_rate: 44100, bit_rate: 128000 },
          generation_config: { speed: request.speed },
        }),
        signal: audioController.signal,
      });
    } catch (error) {
      clearTimeout(headerTimer);
      req.signal?.removeEventListener("abort", onLeave);
      logAttempt({ feature: "voice", provider: "cartesia", model, attempt: 1, status: null, durationMs: Date.now() - began, outcome: classifyThrown(error), next: "none" });
      return json({ error: "provider_unreachable" }, 504);
    }
    clearTimeout(headerTimer);
    req.signal?.removeEventListener("abort", onLeave);
    
    if (!upstream.ok) {
      const mapped = providerError(upstream.status);
      const wait = parseRetryAfter(upstream.headers.get("retry-after"));
      logAttempt({
        feature: "voice",
        provider: "cartesia",
        model,
        attempt: 1,
        status: upstream.status,
        durationMs: Date.now() - began,
        outcome: classifyStatus(upstream.status),
        retryAfterMs: wait,
        next: "none",
      });
      // The body of an error is never read into a log. A wait the provider asked for is passed on to the app.
      const headers = upstream.status === 429 && wait !== null ? { "retry-after": String(Math.max(1, Math.ceil(wait / 1000))) } : undefined;
      return json({ error: mapped.error }, mapped.status, headers);
    }
    logAttempt({ feature: "voice", provider: "cartesia", model, attempt: 1, status: upstream.status, durationMs: Date.now() - began, outcome: "ok", next: "none" });
    
    if (!upstream.body) return json({ error: "provider_error" }, 502);
    return new Response(guardedAudio(upstream, audioController, TIMEOUTS.voiceStreamMs), {
      status: 200,
      headers: { "content-type": "audio/mpeg", "cache-control": "no-store" },
    });
  } catch {
    return json({ error: "server_error" }, 500);
  }
}