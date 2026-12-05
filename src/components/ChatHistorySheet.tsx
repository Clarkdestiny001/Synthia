import { useEffect, useState } from "react";
import { listConversations } from "../conversation/conversation.engine";
import type { SessionSummary } from "../conversation/conversation.model";
import type { CharacterPreview } from "../data/characters";
import { PlusIcon } from "./icons";

interface ChatHistorySheetProps {
  userId: string;
  character: CharacterPreview;
  /** The conversation open right now. */
  currentId: string | null;
  /** Locked while a reply is being written, so the open chat is never swapped mid-answer. */
  locked: boolean;
  onOpen: (sessionId: string) => void;
  onNew: () => void;
  onClose: () => void;
}

function when(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/** Every conversation with this character. Opening one never changes or deletes any of them. */
export function ChatHistorySheet({ userId, character, currentId, locked, onOpen, onNew, onClose }: ChatHistorySheetProps) {
  const [items, setItems] = useState<SessionSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listConversations(userId, character)
      .then((list) => !cancelled && setItems(list))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [userId, character]);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-black/25" />
      <div
        role="dialog"
        aria-label="Chats with this character"
        className="enter-rise relative flex max-h-[82dvh] w-full max-w-xl flex-col gap-3 rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold text-text-primary">Chats with {character.name}</p>
            <p className="text-[0.75rem] text-text-tertiary">Every chat is kept. Pick one to continue it.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary active:scale-95">
            Close
          </button>
        </div>

        <button
          type="button"
          disabled={locked}
          onClick={onNew}
          className="flex items-center justify-center gap-2 rounded-full bg-accent-strong px-4 py-3 text-caption font-semibold text-white active:scale-[0.98] disabled:opacity-50"
        >
          <PlusIcon className="h-4 w-4" />
          New chat
        </button>

        <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto pb-1">
          {!items && !failed && <p className="py-4 text-center text-caption text-text-tertiary">Loading chats...</p>}
          {failed && <p className="py-4 text-center text-caption text-coral">Couldn't load your chats. Close this and try again.</p>}
          {items?.map((item) => {
            const current = item.session.id === currentId;
            return (
              <button
                key={item.session.id}
                type="button"
                disabled={locked || current}
                onClick={() => onOpen(item.session.id)}
                className={`flex flex-col gap-0.5 rounded-2xl border px-3.5 py-2.5 text-left active:scale-[0.99] disabled:active:scale-100 ${
                  current ? "border-accent-strong" : "border-[var(--glass-1-border)]"
                } ${locked && !current ? "opacity-50" : ""}`}
              >
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-body text-text-primary">{item.preview || "New chat"}</span>
                  <span className="shrink-0 text-[0.7rem] text-text-tertiary">{current ? "Open now" : when(item.lastAt)}</span>
                </span>
                {!item.started && <span className="text-[0.75rem] text-text-tertiary">Nothing said yet</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
