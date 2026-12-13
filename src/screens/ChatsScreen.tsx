import { useState } from "react";
import { useT, formatNumber } from "../i18n";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { ChatHistorySheet } from "../components/ChatHistorySheet";
import { ChevronRightIcon } from "../components/icons";
import { timeAgo } from "../chats/chats.logic";
import type { CharacterPreview } from "../data/characters";
import { useChats, type ChatEntry } from "../chats/useChats";
import { startNewConversation } from "../conversation/conversation.engine";
import type { RouteKey } from "../navigation/BottomNav";
import "../styles/home.css";

interface ChatsScreenProps {
  userId?: string;
  /** Characters the app already loaded, so their chats need no extra lookup. */
  known?: CharacterPreview[];
  onNavigate: (route: RouteKey) => void;
  onOpenConversation: (characterId: string, sessionId: string) => void;
  onSignIn: () => void;
}

/**
 * Every character this person has talked to, newest first, each with its latest chat. Tapping a row reopens
 * that chat. "Previous chats" lists all the chats with that character. Nothing here changes any conversation.
 */
export function ChatsScreen({ userId, known, onNavigate, onOpenConversation, onSignIn }: ChatsScreenProps) {
  const { t } = useT();
  const { chats, loading, failed, reload } = useChats(userId, { known });
  const [history, setHistory] = useState<ChatEntry | null>(null);

  return (
    <div className="home-root">
      <div className="home-scene" aria-hidden="true" />
      <div className="enter-rise mx-auto flex max-w-xl flex-col gap-4 px-4 pb-6 pt-4 sm:px-8">
        <div>
          <h1 className="h-text text-[1.7rem] font-semibold leading-tight">{t("nav.chats")}</h1>
          <p className="h-sub text-[0.95rem]">{t("chats.subtitle")}</p>
        </div>

        {!userId && (
          <div className="h-card flex flex-col items-center gap-3 rounded-[1.5rem] p-6 text-center">
            <p className="h-text text-[1.05rem] font-semibold">{t("chats.signInPrompt")}</p>
            <button type="button" onClick={onSignIn} className="h-btn rounded-full px-6 py-2.5 text-[0.95rem] font-semibold active:scale-95">
              {t("auth.signIn")}
            </button>
          </div>
        )}

        {userId && loading && <p className="h-sub py-8 text-center text-[0.95rem]">{t("chats.loading")}</p>}

        {userId && !loading && failed && (
          <div className="h-card flex items-center gap-3 rounded-[1.5rem] p-4">
            <p className="h-sub flex-1 text-[0.95rem]">{t("chats.loadFailed")}</p>
            <button type="button" onClick={reload} className="h-accent text-[0.95rem] font-semibold active:opacity-70">
              {t("common.retry")}
            </button>
          </div>
        )}

        {userId && !loading && !failed && chats.length === 0 && (
          <div className="h-card flex flex-col items-center gap-3 rounded-[1.5rem] p-6 text-center">
            <p className="h-text text-[1.05rem] font-semibold">{t("chats.empty.title")}</p>
            <p className="h-sub text-[0.95rem]">{t("chats.empty.body")}</p>
            <button type="button" onClick={() => onNavigate("home")} className="h-btn rounded-full px-6 py-2.5 text-[0.95rem] font-semibold active:scale-95">
              {t("chats.empty.cta")}
            </button>
          </div>
        )}

        {chats.map((entry) => (
          <div key={entry.characterId} className="h-card flex flex-col gap-2 rounded-[1.5rem] p-3">
            <button
              type="button"
              onClick={() => onOpenConversation(entry.character.id, entry.latest.session.id)}
              className="flex items-center gap-3 text-start active:opacity-80"
            >
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl">
                <CharacterPortrait id={entry.character.id} name={entry.character.name} hue={entry.character.hue} motif={entry.character.motif} imageUrl={entry.character.avatarUrl} size="fill" />
              </div>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="h-text min-w-0 flex-1 truncate text-[1.05rem] font-semibold">{entry.character.name}</span>
                  <span className="h-sub shrink-0 text-[0.8rem]">{timeAgo(entry.latest.lastAt)}</span>
                </span>
                <span className="h-sub block truncate text-[0.9rem]">{entry.latest.preview || t("chats.openChat")}</span>
              </span>
              <ChevronRightIcon className="h-text h-5 w-5 shrink-0" />
            </button>
            {entry.count > 1 && (
              <button
                type="button"
                onClick={() => setHistory(entry)}
                className="h-accent self-start rounded-full border border-[var(--h-line)] px-3.5 py-1.5 text-[0.85rem] font-semibold active:opacity-70"
              >
                {t("chats.previous", { count: formatNumber(entry.count) })}
              </button>
            )}
          </div>
        ))}
      </div>

      {history && userId && (
        <ChatHistorySheet
          userId={userId}
          character={history.character}
          currentId={null}
          locked={false}
          onClose={() => setHistory(null)}
          onOpen={(sessionId) => {
            setHistory(null);
            onOpenConversation(history.character.id, sessionId);
          }}
          onNew={() => {
            const character = history.character;
            setHistory(null);
            startNewConversation(userId, character)
              .then((opened) => onOpenConversation(character.id, opened.session.id))
              .catch(() => reload());
          }}
        />
      )}
    </div>
  );
}
