import { useCallback, useEffect, useRef, useState } from "react";
import { conversationRepository } from "../conversation/conversation.repository";
import { getCharacter } from "../characters/character.service";
import type { CharacterPreview } from "../data/characters";
import { groupChats, type ChatGroup } from "./chats.logic";

export interface ChatEntry extends ChatGroup {
  character: CharacterPreview;
}

export interface ChatsState {
  chats: ChatEntry[];
  /** True only while there is nothing to show yet. A repeat visit shows the last result straight away. */
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

interface Options {
  /** Characters the screen already has. A chat with one of these needs no extra lookup. */
  known?: CharacterPreview[];
  /** How many chats to return (Home needs 1, Chats needs all). */
  limit?: number;
  /** How many recent sessions to read. Home needs far fewer than Chats. */
  window?: number;
}

// The last result for each person and size, so coming back to Home or Chats paints at once and then refreshes quietly.
const cache = new Map<string, ChatEntry[]>();
const MIN_GAP_MS = 15000;

/**
 * The person's real chats, one entry per character, newest first. Characters come from the lists the screen
 * already holds; only a chat with a character that is not in them (someone else's, or opened from a link) is looked
 * up by id. Platform characters are left out. Reloads when the app comes back to the front, at most every 15 seconds.
 */
export function useChats(userId: string | undefined, options: Options = {}): ChatsState {
  const { limit = 200, window = 60 } = options;
  const key = `${userId ?? ""}:${window}:${limit}`;
  const [chats, setChats] = useState<ChatEntry[]>(() => cache.get(key) ?? []);
  const [loading, setLoading] = useState(Boolean(userId) && !cache.has(key));
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  // Read through a ref so a changing list never triggers another fetch by itself.
  const knownRef = useRef<CharacterPreview[]>(options.known ?? []);
  knownRef.current = options.known ?? [];
  const lastLoad = useRef(0);

  useEffect(() => {
    if (!userId) {
      setChats([]);
      setLoading(false);
      return;
    }
    const cached = cache.get(key);
    setChats(cached ?? []);
    setLoading(!cached);
    let cancelled = false;

    async function load() {
      lastLoad.current = Date.now();
      try {
        const summaries = await conversationRepository.listRecentActivity(userId as string, 200, window);
        const ids = [...new Set(summaries.map((s) => s.session.characterId))];
        const byId = new Map<string, CharacterPreview>(knownRef.current.map((c) => [c.id, c]));
        const missing = ids.filter((id) => !byId.has(id));
        const found = await Promise.all(missing.map((id) => getCharacter(id).catch(() => null)));
        found.forEach((character, index) => {
          if (character) byId.set(missing[index], character);
        });
        const hidden = new Set(ids.filter((id) => !byId.has(id) || byId.get(id)?.isSystem));
        const entries = groupChats(summaries, hidden)
          .slice(0, limit)
          .map((group) => ({ ...group, character: byId.get(group.characterId) as CharacterPreview }));
        cache.set(key, entries);
        if (!cancelled) {
          setChats(entries);
          setFailed(false);
        }
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();

    function onVisible() {
      if (document.visibilityState === "visible" && Date.now() - lastLoad.current > MIN_GAP_MS) void load();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, key, window, limit, tick]);

  return { chats, loading, failed, reload };
}
