import { supabase } from "../lib/supabase";
import { base64ToFile, isAllowedGeneratedMime } from "../chat/chat.logic";
import { ProviderError } from "./geminiProvider";

const ENDPOINT = "/api/generate-image";

let configuredCheck: Promise < boolean > | null = null;

/** Whether the server has an image model set up. One cheap check per page load; false on any error. */
export function isImageGenerationConfigured(): Promise < boolean > {
  if (!configuredCheck) {
    configuredCheck = fetch(ENDPOINT, { method: "GET" })
      .then((response) => (response.ok ? response.json() : { configured: false }))
      .then((data: { configured ? : boolean }) => Boolean(data?.configured))
      .catch(() => false);
  }
  return configuredCheck;
}

/** Asks the server for a picture and returns it as a File, ready for the normal attachment upload. */
export async function generateImageFile(prompt: string): Promise < File > {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ prompt }),
    });
  } catch {
    throw new ProviderError("Couldn't reach the server. Check your connection and try again.");
  }
  
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error ? : unknown } | null;
    const code = typeof body?.error === "string" ? body.error : "";
    if (response.status === 401) throw new ProviderError("Your session expired. Sign out and sign back in.");
    if (code === "not_configured") throw new ProviderError("Image generation isn't set up yet.");
    if (code === "ai_busy") throw new ProviderError("The image maker is busy right now. Wait a minute and try again.");
    if (code === "ai_unavailable") throw new ProviderError("Image generation is unavailable right now (model, key or plan issue).");
    if (code === "image_blocked") throw new ProviderError("That one couldn't be made. Try describing it differently.");
    throw new ProviderError("Couldn't make that image. Try again.");
  }
  
  const data = (await response.json().catch(() => null)) as { mime ? : unknown;
    data ? : unknown } | null;
  if (!data || typeof data.mime !== "string" || typeof data.data !== "string" || !isAllowedGeneratedMime(data.mime)) {
    throw new ProviderError("The image maker didn't send a picture back.");
  }
  try {
    return base64ToFile(data.data, data.mime);
  } catch {
    throw new ProviderError("The picture came back damaged. Try again.");
  }
}