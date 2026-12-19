// Image generation for the chat. Edge runtime.
//
// Uses the Gemini key the chat already has (GEMINI_API_KEY). It stays OFF until a second variable is set:
//   GEMINI_IMAGE_MODEL -> the name of an image-capable Gemini model your key may use.
// There is deliberately no default model name, so nothing is assumed about your plan.
//
// GET  -> { configured: boolean }  (no call to Google, no secrets)
// POST -> { prompt } with the person's Supabase token -> { mime, data } (base64 picture)

import { requireEligible, providerPermitted } from "./_lib/policy";

export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const MAX_PROMPT = 600;
const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp"]);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function imageConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_IMAGE_MODEL);
}

async function verifyUser(req: Request): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const match = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { authorization: `Bearer ${match[1]}`, apikey: SUPABASE_ANON_KEY },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { id?: unknown };
    return typeof data.id === "string" ? data.id : null;
  } catch {
    return null;
  }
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
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY as string },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
          }),
        }
      );
    } catch {
      return json({ error: "ai_busy" }, 502);
    }

    if (response.status === 429 || response.status >= 500) return json({ error: "ai_busy" }, 502);
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      return json({ error: "ai_unavailable" }, 502);
    }
    if (!response.ok) return json({ error: "image_failed" }, 502);

    const data = await response.json().catch(() => null);
    const image = extractImage(data);
    if (!image) {
      // A safety block or a text-only answer. Nothing is invented in its place.
      return json({ error: "image_blocked" }, 422);
    }
    return json(image);
  } catch (error) {
    console.error("[api/generate-image] unhandled", error);
    return json({ error: "Something went wrong." }, 500);
  }
}
