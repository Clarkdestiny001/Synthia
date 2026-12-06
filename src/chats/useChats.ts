import { useCallback, useEffect, useState } from "react";
import { conversationRepository } from "../conversation/conversation.repository";
import { getCharacter } from "../characters/character.service";
import type { CharacterPreview } from "../data/characters";
import { groupChats, type ChatGroup } from "./chats.logic";

export interface ChatEntry extends ChatGroup {
  character: CharacterPreview;
}

export interface ChatsState {
  chats: ChatEntry[];
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

/**
 * The person's real chats, one entry per character, newest first. Characters are looked up by id, so a chat
 * with a character that is not in the Home lists (someone else's, or opened from a link) still shows.
 * Platform characters are left out. Reloads when the app comes back to the front.
 */
export function useChats(userId: string | undefined): ChatsState {
  const [chats, setChats] = useState<ChatEntry[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!userId) {
      setChats([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    async function load() {
      try {
        const summaries = await conversationRepository.listRecentActivity(userId as string, 200, 60);
        const ids = [...new Set(summaries.map((s) => s.session.characterId))];
        const found = await Promise.all(ids.map((id) => getCharacter(id).catch(() => null)));
        const byId = new Map<string, CharacterPreview>();
        found.forEach((character, index) => {
          if (character) byId.set(ids[index], character);
        });
        const hidden = new Set(ids.filter((id) => !byId.has(id) || byId.get(id)?.isSystem));
        const entries = groupChats(summaries, hidden).map((group) => ({ ...group, character: byId.get(group.characterId) as CharacterPreview }));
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
      if (document.visibilityState === "visible") void load();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, tick]);

  return { chats, loading, failed, reload };
}
