import { supabase } from "../lib/supabase";
import type { MemoryExtractor } from "./memory-extractor.interface";
import type { MemoryInput } from "./memory.model";

const ENDPOINT = "/api/memory-extract";

/**
 * Implements the provider-neutral MemoryExtractor interface by calling our
 * own /api/memory-extract endpoint, which is the only thing that talks to
 * Gemini for extraction. Nothing Gemini-specific lives on the client, and
 * the API key never leaves the server.
 *
 * Throws on any failure. That's deliberate: the engine treats extraction as
 * best-effort and catches it, so a failure never touches the conversation —
 * but it also never gets quietly turned into a made-up "no memories" result
 * inside the adapter.
 */
export const geminiMemoryExtractor: MemoryExtractor = {
  async extract({ characterName, messages, existingMemories }): Promise<MemoryInput[]> {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;

    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ characterName, messages, existingMemories }),
      });
    } catch {
      throw new Error("Couldn't reach the memory service.");
    }

    if (!response.ok) {
      throw new Error("Memory extraction failed.");
    }

    const data = (await response.json().catch(() => null)) as { memories?: unknown } | null;
    if (!data || !Array.isArray(data.memories)) {
      throw new Error("Memory extraction returned an unreadable response.");
    }

    // The server already validates and clamps; memory.service sanitises again
    // before anything is persisted, so this is a shape check, not trust.
    return data.memories as MemoryInput[];
  },
};
