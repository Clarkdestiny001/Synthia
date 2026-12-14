import { supabase } from "../lib/supabase";
import { base64ToFile, isAllowedGeneratedMime } from "../chat/chat.logic";
import { ProviderError } from "./geminiProvider";
import { tr } from "../i18n/store";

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
    throw new ProviderError(tr("auth.err.network"));
  }
  
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error ? : unknown } | null;
    const code = typeof body?.error === "string" ? body.error : "";
    if (response.status === 401) throw new ProviderError(tr("chat.err.sessionExpired"));
    if (code === "not_configured") throw new ProviderError(tr("chat.err.imageNotSetUp"));
    if (code === "ai_busy") throw new ProviderError(tr("chat.err.imageBusy"));
    if (code === "ai_unavailable") throw new ProviderError(tr("chat.err.imageUnavailable"));
    if (code === "image_blocked") throw new ProviderError(tr("chat.err.imageBlocked"));
    throw new ProviderError(tr("chat.err.image"));
  }
  
  const data = (await response.json().catch(() => null)) as { mime ? : unknown;
    data ? : unknown } | null;
  if (!data || typeof data.mime !== "string" || typeof data.data !== "string" || !isAllowedGeneratedMime(data.mime)) {
    throw new ProviderError(tr("chat.err.imageNoPicture"));
  }
  try {
    return base64ToFile(data.data, data.mime);
  } catch {
    throw new ProviderError(tr("chat.err.imageDamaged"));
  }
}