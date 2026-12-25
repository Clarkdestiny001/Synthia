// Image generation for the chat. Edge runtime.
//
// Uses the Gemini key the chat already has (GEMINI_API_KEY). It is OFF by default and needs THREE things:
//   IMAGE_GENERATION_ENABLED -> exactly "true" (the pause switch; absent means paused)
//   GEMINI_IMAGE_MODEL       -> the name of an image-capable Gemini model your key may use
//   GEMINI_API_KEY           -> already set for the chat
// There is deliberately no default model name, so nothing is assumed about your plan.
//
// GET  -> { configured: boolean }  (no call to Google, no secrets; false while paused)
// POST -> { prompt } with the person's Supabase token -> { mime, data } (base64 picture). Refused with 503
//         not_configured while paused.

import { requireEligible, providerPermitted } from "./_lib/policy";
import { TIMEOUTS, classifyStatus, classifyThrown, fetchAuthUser, logAttempt, parseRetryAfter, withDeadline } from "./_lib/providerCall";

export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const MAX_PROMPT = 600;
const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp"]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/**
 * Image generation is OFF unless IMAGE_GENERATION_ENABLED is exactly "true". Having a key and a model name is not enough:
 * the model name can sit in the settings while the feature stays paused. With the switch missing, GET says
 * configured:false and POST refuses without calling anyone.
 */
export function imageEnabled(): boolean {
  return process.env.IMAGE_GENERATION_ENABLED === "true";
}

export function imageConfigured(): boolean {
  return imageEnabled() && Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_IMAGE_MODEL);
}

async function verifyUser(req: Request): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const user = await fetchAuthUser(SUPABASE_URL, SUPABASE_ANON_KEY, match[1], req.signal);
  return user ? user.id : null;
}

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
  inline_data?: { mime_type?: string; data?: string };
}

/** Pulls the first picture out of a Gemini response. Exported for tests. */
export function extractImage(data: unknown): { mime: string; data: string } | null {
  const candidates = (data as { candidates?: { content?: { parts?: GeminiPart[] } }[] })?.candidates;
  const parts = candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const inline = part.inlineData ?? part.inline_data;
    const mime = (part.inlineData?.mimeType ?? part.inline_data?.mime_type ?? "").toLowerCase();
    if (inline?.data && ALLOWED.has(mime)) return { mime, data: inline.data };
  }
  return null;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === "GET") return json({ configured: imageConfigured() });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  // Paused means paused: nothing below runs, no sign-in check, no policy check, no provider call.
  if (!imageEnabled()) return json({ error: "not_configured" }, 503);
  const requestStartedAt = Date.now();

  try {
    const userId = await verifyUser(req);
    if (!userId) return json({ error: "Unauthorized" }, 401);
    const gate = await requireEligible(req, userId, "image", "image_generation");
    if (!gate.ok) return gate.response;
    if (!providerPermitted(gate.policy, "gemini")) return json({ error: "age_policy", decision: "provider_restricted" }, 403);
    if (!imageConfigured()) return json({ error: "not_configured" }, 503);

    let body: { prompt?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid request." }, 400);
    }
    const prompt = typeof body.prompt === "string" ? body.prompt.replace(/\s+/g, " ").trim() : "";
    if (!prompt || prompt.length > MAX_PROMPT) return json({ error: "Invalid request." }, 400);

    const model = process.env.GEMINI_IMAGE_MODEL as string;
    // One call, no repeat: an image costs money and a repeat after a slow answer could be billed twice.
    // The deadline covers reading the answer, aborts the request itself, and ends early if the person leaves.
    // Vercel's Edge runtime wants a first byte within 25 seconds, so the deadline sits just under that.
    const began = Date.now();
    // The first byte must leave before Vercel's 25 seconds, so the call gets what is left of the request's own window,
    // never more than the image limit. Too little left means the provider is not asked at all (nothing is billed).
    const allowedMs = Math.min(TIMEOUTS.image, TIMEOUTS.firstByteMs - (began - requestStartedAt));
    if (allowedMs < TIMEOUTS.minProviderMs) {
      logAttempt({ feature: "image", provider: "gemini", model, attempt: 0, status: null, durationMs: 0, outcome: "timeout", next: "none", reason: "no_time_left" });
      return json({ error: "ai_busy" }, 502);
    }
    let status: number | null = null;
    let data: unknown = null;
    try {
      const result = await withDeadline(
        allowedMs,
        async (signal) => {
          const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
              method: "POST",
              signal,
              headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY as string },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
              }),
            }
          );
          const parsed = response.ok ? await response.json().catch(() => null) : await response.text().then(() => null, () => null);
          return { status: response.status, ok: response.ok, retryAfter: parseRetryAfter(response.headers.get("retry-after")), parsed };
        },
        req.signal
      );
      status = result.status;
      data = result.parsed;
      const cls = result.ok ? "ok" : classifyStatus(result.status);
      logAttempt({ feature: "image", provider: "gemini", model, attempt: 1, status, durationMs: Date.now() - began, outcome: cls, retryAfterMs: result.retryAfter, next: "none" });
      if (!result.ok) {
        // Internally these are different (capacity, bad key or access, bad request). The person only gets "busy",
        // "unavailable" or "failed", the same three messages as before.
        if (cls === "rate_limited" || cls === "server_error") return json({ error: "ai_busy" }, 502);
        if (cls === "auth" || cls === "not_found") return json({ error: "ai_unavailable" }, 502);
        return json({ error: "image_failed" }, 502);
      }
    } catch (error) {
      logAttempt({ feature: "image", provider: "gemini", model, attempt: 1, status, durationMs: Date.now() - began, outcome: classifyThrown(error), next: "none" });
      return json({ error: "ai_busy" }, 502);
    }

    const image = extractImage(data);
    if (!image) {
      // A safety block or a text-only answer. Nothing is invented in its place.
      return json({ error: "image_blocked" }, 422);
    }
    return json(image);
  } catch (error) {
    console.error("[api/generate-image] unhandled", { name: error instanceof Error ? error.name : "unknown" });
    return json({ error: "Something went wrong." }, 500);
  }
}
