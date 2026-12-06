import { useEffect, useState } from "react";
import { conversationRepository } from "../conversation/conversation.repository";
import type { SessionSummary } from "../conversation/conversation.model";

/**
 * The person's real recent conversations, newest first, only chats where they have said something.
 * Empty while loading, when signed out, or if loading fails. Nothing is invented. Refreshes when the app
 * comes back to the front, so "Continue chatting" is current after being away.
 */
export function useRecentActivity(userId: string | undefined): SessionSummary[] {
  const [items, setItems] = useState<SessionSummary[]>([]);

  useEffect(() => {
    if (!userId) {
      setItems([]);
      return;
    }
    let cancelled = false;
    async function load() {
      if (!userId || document.visibilityState !== "visible") return;
      try {
        const list = await conversationRepository.listRecentActivity(userId);
        if (!cancelled) setItems(list);
      } catch {
        /* Home still works without it */
      }
    }
    void load();
    document.addEventListener("visibilitychange", load);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", load);
    };
  }, [userId]);

  return items;
}
