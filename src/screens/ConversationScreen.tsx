import { useEffect, useRef, useState } from "react";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { BackIcon, MoreIcon, SendIcon } from "../components/icons";
import type { CharacterPreview } from "../data/characters";
import {
  generateMockReply,
  getInitialMessages,
  getTypingLabel,
  type ConversationMessage,
} from "../conversation/mockConversation";

interface ConversationScreenProps {
  character: CharacterPreview;
  onBack: () => void;
}

/**
 * Character-first conversation screen. Message content and pacing come
 * from `conversation/mockConversation` — this component only renders
 * whatever messages it's given and calls `generateMockReply` on send, so
 * swapping the mock layer for a real Conversation Engine / LLMProvider
 * later doesn't require touching this file's structure.
 */
export function ConversationScreen({ character, onBack }: ConversationScreenProps) {
  const [messages, setMessages] = useState<ConversationMessage[]>(() =>
    getInitialMessages(character.id, character.name)
  );
  const [draft, setDraft] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const turnRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, isTyping]);

  function handleSend() {
    const text = draft.trim();
    if (!text) return;

    setMessages((prev) => [...prev, { id: `user-${Date.now()}`, role: "user", content: text }]);
    setDraft("");
    setIsTyping(true);

    const turn = turnRef.current;
    turnRef.current += 1;

    // Deterministic mock reply only — no LLM call here. This timeout + call
    // is the entire "response layer"; replacing it with a real
    // Conversation Engine / LLMProvider call is the only change needed later.
    window.setTimeout(() => {
      const reply = generateMockReply(character.id, turn);
      setMessages((prev) => [
        ...prev,
        { id: `${character.id}-${Date.now()}`, role: "character", content: reply },
      ]);
      setIsTyping(false);
    }, 900);
  }

  const accent = `hsl(${character.hue}, 50%, 55%)`;

  function shouldShowAvatar(index: number): boolean {
    return messages[index].role === "character" && (index === 0 || messages[index - 1].role !== "character");
  }

  return (
    <div className="atmosphere flex h-dvh flex-col overflow-hidden">
      {/* Compact character-first header */}
      <header className="chrome-surface z-10 flex shrink-0 items-center gap-3 border-b border-[var(--glass-1-border)] px-3 py-2.5 sm:px-6">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-tertiary transition duration-fast ease-out hover:text-text-primary active:scale-95"
        >
          <BackIcon className="h-5 w-5" />
        </button>
        <div className="relative shrink-0">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1.5 rounded-full blur-md transition-opacity duration-medium"
            style={{ backgroundColor: accent, opacity: isTyping ? 0.5 : 0 }}
          />
          <CharacterPortrait
            id={character.id}
            name={character.name}
            hue={character.hue}
            motif={character.motif}
            imageUrl={character.avatarUrl}
            size="sm"
            className="relative !h-9 !w-9 !rounded-full"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-caption font-semibold text-text-primary">{character.name}</p>
          <p className="truncate text-[0.7rem] text-text-tertiary">
            {isTyping ? getTypingLabel(character.name) : character.presence ?? character.tag}
          </p>
        </div>
        <button
          type="button"
          aria-label="More"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-tertiary transition duration-fast ease-out hover:text-text-primary active:scale-95"
        >
          <MoreIcon className="h-4 w-4" />
        </button>
      </header>

      {/* Conversation — editorial text, not message bubbles */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-5 sm:px-8">
        <div className="mx-auto flex max-w-xl flex-col">
          {messages.map((message, index) => {
            const isCharacter = message.role === "character";
            const previousSameRole = index > 0 && messages[index - 1].role === message.role;

            return (
              <div
                key={message.id}
                className={`flex items-end gap-2 ${previousSameRole ? "mt-1" : "mt-4"} ${
                  isCharacter ? "justify-start" : "justify-end"
                }`}
              >
                {isCharacter && (
                  <div className="h-6 w-6 shrink-0">
                    {shouldShowAvatar(index) && (
                      <CharacterPortrait
                        id={character.id}
                        name={character.name}
                        hue={character.hue}
                        motif={character.motif}
                        imageUrl={character.avatarUrl}
                        size="sm"
                        className="!h-6 !w-6 !rounded-full"
                      />
                    )}
                  </div>
                )}
                {isCharacter ? (
                  <p
                    className="max-w-[80%] border-l-2 pl-3 text-body leading-relaxed text-text-primary"
                    style={{ borderColor: accent }}
                  >
                    {message.content}
                  </p>
                ) : (
                  <p className="max-w-[80%] rounded-2xl bg-[var(--bg-elevated)] px-3.5 py-2 text-body leading-relaxed text-text-primary">
                    {message.content}
                  </p>
                )}
              </div>
            );
          })}

          {isTyping && (
            <div className="mt-4 flex items-end gap-2">
              <div className="h-6 w-6 shrink-0">
                <CharacterPortrait
                  id={character.id}
                  name={character.name}
                  hue={character.hue}
                  motif={character.motif}
                  imageUrl={character.avatarUrl}
                  size="sm"
                  className="!h-6 !w-6 !rounded-full"
                />
              </div>
              <p className="flex items-center gap-1.5 text-caption italic text-text-tertiary">
                <span
                  className="breathing-dot h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: accent }}
                  aria-hidden="true"
                />
                {getTypingLabel(character.name)}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Composer — glass, part of the environment, never covers the last message */}
      <div className="chrome-surface shrink-0 border-t border-[var(--glass-1-border)] px-3 pb-[env(safe-area-inset-bottom)] pt-2.5 sm:px-6">
        <div className="mx-auto flex max-w-xl items-end gap-2 pb-2.5">
          <textarea
            rows={1}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleSend();
              }
            }}
            placeholder={`Message ${character.name}...`}
            className="max-h-28 flex-1 resize-none rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!draft.trim()}
            aria-label="Send"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white transition duration-fast ease-out active:scale-95 disabled:opacity-40"
          >
            <SendIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
