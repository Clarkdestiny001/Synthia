import type { SessionSummary } from "../conversation/conversation.model";

/** One character the person has actually talked to: their newest chat, and how many chats there are in all. */
export interface ChatGroup {
  characterId: string;
  latest: SessionSummary;
  count: number;
}

/**
 * Groups real conversations by character. Only chats where the person has said something count, so a chat that
 * is just a greeting never shows up. The result is newest activity first, and it never changes any session.
 * Characters in `hiddenIds` (platform characters such as Synthia, whose chats live in the service center) are left out.
 */
export function groupChats(summaries: SessionSummary[], hiddenIds: ReadonlySet < string > = new Set()): ChatGroup[] {
  const groups = new Map < string,
    ChatGroup > ();
  for (const item of summaries) {
    if (!item.started) continue;
    const characterId = item.session.characterId;
    if (hiddenIds.has(characterId)) continue;
    const existing = groups.get(characterId);
    if (!existing) {
      groups.set(characterId, { characterId, latest: item, count: 1 });
    } else {
      existing.count += 1;
      if (Date.parse(item.lastAt) > Date.parse(existing.latest.lastAt)) existing.latest = item;
    }
  }
  return [...groups.values()].sort((a, b) => Date.parse(b.latest.lastAt) - Date.parse(a.latest.lastAt));
}

/** "2 hours ago", "Yesterday", "3 Dec". Used by Home and Chats so both say the same thing. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}