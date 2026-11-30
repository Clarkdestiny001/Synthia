import { useEffect, useRef, useState } from "react";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { BackIcon, MoreIcon, SendIcon } from "../components/icons";
import type { CharacterPreview } from "../data/characters";
import { useAuth } from "../auth/AuthProvider";
import { getTypingLabel } from "../conversation/mockConversation";
import { openConversation, sendMessage } from "../conversation/conversation.engine";
import type { Message, Session } from "../conversation/conversation.model";
import { geminiProvider, isGeminiConfigured, ProviderError } from "../providers/geminiProvider";
import { isSpeechSupported, speakText, stopSpeaking, unlockSpeech } from "../voice/speech";

function SpeakerIcon({ className, muted }: { className?: string; muted?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" />
      {muted ? (
        <path d="M16 9.5l5 5M21 9.5l-5 5" />
      ) : (
        <>
          <path d="M15.5 9a4 4 0 010 6" />
          <path d="M18 6.5a7.5 7.5 0 010 11" />
        </>
      )}
    </svg>
  );
}

interface ConversationScreenProps {
  character: CharacterPreview;
  onBack: () => void;
}

/**
 * Character-first conversation screen. All persistence and reply logic
 * lives in conversation.engine.ts — this component loads a conversation
 * once on open, renders whatever messages come back, and calls
 * `sendMessage` on send. No Supabase calls happen here.
 */
export function ConversationScreen({ character, onBack }: ConversationScreenProps) {
  const { user } = useAuth();

  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draft, setDraft] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Read replies out loud. On by default; the choice is remembered on this device.
  const [autoRead, setAutoRead] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("synthia:autoRead") !== "0";
    } catch {
      return true;
    }
  });
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Stop talking when leaving the chat.
  useEffect(() => () => stopSpeaking(), []);

  function speakMessage(messageId: string, content: string) {
    setSpeakingId(messageId);
    speakText(content, () => setSpeakingId((current) => (current === messageId ? null : current)));
  }

  function toggleAutoRead() {
    const next = !autoRead;
    setAutoRead(next);
    try {
      window.localStorage.setItem("synthia:autoRead", next ? "1" : "0");
    } catch {
      // Remembering the choice is optional.
    }
    if (next) {
      unlockSpeech();
    } else {
      stopSpeaking();
      setSpeakingId(null);
    }
  }

  function toggleSpeak(message: Message) {
    if (speakingId === message.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    speakMessage(message.id, message.content);
  }

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    openConversation(user.id, character)
      .then((result) => {
        if (cancelled) return;
        setSession(result.session);
        setMessages(result.messages);
      })
      .catch(() => {
        if (!cancelled) setLoadError("This conversation couldn't be loaded. Check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character.id, user?.id]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, isTyping]);

  function retryLoad() {
    if (!user) return;
    setLoading(true);
    setLoadError(null);
    openConversation(user.id, character)
      .then((result) => {
        setSession(result.session);
        setMessages(result.messages);
      })
      .catch(() => setLoadError("This conversation couldn't be loaded. Check your connection and try again."))
      .finally(() => setLoading(false));
  }

  async function handleSend() {
    const text = draft.trim();
    if (!text || !session || isTyping) return;

    const historyBeforeSend = messages;
    const optimisticId = `pending-${Date.now()}`;

    // Pressing Send is the tap that lets the phone speak the reply later.
    if (autoRead) unlockSpeech();

    setSendError(null);
    setMessages((prev) => [
      ...prev,
      { id: optimisticId, sessionId: session.id, role: "user", content: text, createdAt: new Date().toISOString() },
    ]);
    setDraft("");
    setIsTyping(true);

    try {
      // Real intelligence when it's actually configured on the server;
      // otherwise this falls back to the mock layer inside sendMessage.
      // Once we've decided to use Gemini, a failure here throws — it never
      // gets silently replaced with a mock reply.
      const useGemini = await isGeminiConfigured();
      const result = await sendMessage({
        session,
        character,
        content: text,
        history: historyBeforeSend,
        provider: useGemini ? geminiProvider : undefined,
      });
      setMessages((prev) => [
        ...prev.filter((message) => message.id !== optimisticId),
        result.userMessage,
        result.characterMessage,
      ]);
      if (autoRead) speakMessage(result.characterMessage.id, result.characterMessage.content);
    } catch (error) {
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setDraft(text);
      setSendError(error instanceof ProviderError ? error.message : "Couldn't send that message. Try again.");
    } finally {
      setIsTyping(false);
    }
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
        {isSpeechSupported && (
          <button
            type="button"
            onClick={toggleAutoRead}
            aria-label={autoRead ? "Turn off voice replies" : "Turn on voice replies"}
            aria-pressed={autoRead}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition duration-fast ease-out active:scale-95 ${
              autoRead ? "bg-accent/15 text-accent-strong" : "text-text-tertiary hover:text-text-primary"
            }`}
          >
            <SpeakerIcon className="h-4 w-4" muted={!autoRead} />
          </button>
        )}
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
          {!user && (
            <p className="mt-8 text-center text-body text-text-secondary">
              Sign in to talk with {character.name}.
            </p>
          )}

          {user && loading && (
            <p className="mt-8 text-center text-body text-text-secondary">Loading conversation...</p>
          )}

          {user && !loading && loadError && (
            <div className="mt-8 flex flex-col items-center gap-3 text-center">
              <p className="text-body text-text-secondary">{loadError}</p>
              <button
                type="button"
                onClick={retryLoad}
                className="text-caption font-medium text-accent-strong"
              >
                Try again
              </button>
            </div>
          )}

          {user &&
            !loading &&
            !loadError &&
            messages.map((message, index) => {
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
                  {isCharacter && isSpeechSupported && (
                    <button
                      type="button"
                      onClick={() => toggleSpeak(message)}
                      aria-label={speakingId === message.id ? "Stop reading" : "Read this out loud"}
                      className={`mb-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition duration-fast ease-out active:scale-95 ${
                        speakingId === message.id ? "text-accent-strong" : "text-text-tertiary hover:text-text-primary"
                      }`}
                    >
                      <SpeakerIcon className="h-3.5 w-3.5" />
                    </button>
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
        <div className="mx-auto flex max-w-xl flex-col gap-1.5 pb-2.5">
          {sendError && <p className="text-caption text-coral">{sendError}</p>}
          <div className="flex items-end gap-2">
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
              disabled={!user || loading || Boolean(loadError)}
              placeholder={`Message ${character.name}...`}
              className="max-h-28 flex-1 resize-none rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none disabled:opacity-50"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!user || loading || Boolean(loadError) || !draft.trim() || isTyping}
              aria-label="Send"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white transition duration-fast ease-out active:scale-95 disabled:opacity-40"
            >
              <SendIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
