import { useEffect, useRef, useState } from "react";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { BackIcon, MoreIcon, PlusIcon } from "../components/icons";
import { ChatHistorySheet } from "../components/ChatHistorySheet";
import { ChatBackground, ChatBackgroundSheet } from "../components/BackgroundPicker";
import { effectiveChatBackground, useBackgroundVersion } from "../lib/backgrounds";
import { ChatComposer, type PendingAttachment } from "../components/ChatComposer";
import { AttachmentView } from "../components/AttachmentView";
import { MessageActions } from "../components/MessageActions";
import { MessageContent } from "../components/MessageContent";
import { ScheduleCards } from "../components/ScheduleCards";
import { proactiveRepository, type Schedule } from "../proactive/proactive.repository";
import { conversationRepository } from "../conversation/conversation.repository";
import type { CharacterPreview } from "../data/characters";
import { useAuth } from "../auth/AuthProvider";
import { getTypingLabel } from "../conversation/mockConversation";
import {
  openConversation,
  openConversationById,
  startNewConversation,
  sendMessage,
  regenerateReply,
  setMessageFeedback,
} from "../conversation/conversation.engine";
import type { Message, MessageFeedback, Session } from "../conversation/conversation.model";
import { ProviderError, geminiProvider, isGeminiConfigured } from "../providers/geminiProvider";
import { isSpeechSupported, speakText, stopSpeaking } from "../voice/speech";

const MAX_ATTACHMENTS = 4;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface ConversationScreenProps {
  character: CharacterPreview;
  onBack: () => void;
  /** Opens a chat with Synthia about this avatar. Not offered for platform characters. */
  onReport?: (character: CharacterPreview, sessionId: string) => void;
  /** In the chat with Synthia: opens the report screen with a list of chats to pick from. */
  onPickReport?: () => void;
  /** Text already typed in the box when the chat opens. */
  initialDraft?: string;
  /** Open this exact conversation (for example the one a character wrote to) instead of the last one used. */
  initialSessionId?: string;
}

/**
 * Character-first conversation screen. All persistence and reply logic
 * lives in conversation.engine.ts, this component loads a conversation
 * once on open, renders whatever messages come back, and calls
 * `sendMessage` on send. No Supabase calls happen here.
 */
export function ConversationScreen({ character, onBack, onReport, onPickReport, initialDraft, initialSessionId }: ConversationScreenProps) {
  const { user } = useAuth();

  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draft, setDraft] = useState(initialDraft ?? "");
  const [menuOpen, setMenuOpen] = useState(false);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  useBackgroundVersion();
  const hasBackground = effectiveChatBackground(character.id) !== null;
  // Name, gender and age, so the character talks to the right person the right way.
  const [isTyping, setIsTyping] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAttachment[]>([]);

  const [speakingId, setSpeakingId] = useState<string | null>(null);

  // Reminders and check-ins this character has offered and the person has not answered yet.
  const [drafts, setDrafts] = useState<Schedule[]>([]);
  const [proactiveOn, setProactiveOn] = useState(true);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Stop talking when leaving the chat.
  useEffect(() => () => stopSpeaking(), []);

  // Free the local picture previews when leaving the chat.
  const pendingRef = useRef<PendingAttachment[]>([]);
  pendingRef.current = pending;
  useEffect(
    () => () => {
      pendingRef.current.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
    },
    []
  );

  function addFiles(files: File[]) {
    const room = MAX_ATTACHMENTS - pending.length;
    const accepted: PendingAttachment[] = [];
    let tooBig = false;
    for (const file of files) {
      if (accepted.length >= room) break;
      if (file.size > MAX_FILE_BYTES) {
        tooBig = true;
        continue;
      }
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      });
    }
    setPending((prev) => [...prev, ...accepted]);
    if (tooBig) setSendError("That file is over 10 MB, so it was skipped.");
    else if (files.length > room) setSendError(`You can send up to ${MAX_ATTACHMENTS} files at a time.`);
    else setSendError(null);
  }

  function removeAttachment(id: string) {
    setPending((prev) => {
      const gone = prev.find((item) => item.id === id);
      if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  }

  function speakMessage(messageId: string, content: string) {
    setSpeakingId(messageId);
    speakText(
      content,
      () => setSpeakingId((current) => (current === messageId ? null : current)),
      () => setSendError("Couldn't play the sound. Check that your phone isn't on silent and the volume is up, then try again.")
    );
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

    const first = initialSessionId
      ? openConversationById(user.id, character, initialSessionId).catch(() => openConversation(user.id, character))
      : openConversation(user.id, character);
    first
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
  }, [messages, isTyping, drafts]);

  async function loadDrafts(sessionId: string) {
    if (character.isSystem) return;
    try {
      setDrafts(await proactiveRepository.listDrafts(sessionId));
    } catch {
      /* cards are optional, the chat still works */
    }
  }

  // Opening the chat: show any offers waiting for an answer, mark proactive messages as seen, read this character's switch.
  const sessionId = session?.id;
  useEffect(() => {
    if (!sessionId || character.isSystem) return;
    void loadDrafts(sessionId);
    void proactiveRepository.markSeen(sessionId);
    void proactiveRepository.isCharacterEnabled(character.id).then(setProactiveOn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // A message the character sends on its own can arrive while the chat is open. Check now and then.
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const typingRef = useRef(false);
  typingRef.current = isTyping;
  useEffect(() => {
    if (!sessionId || character.isSystem) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible" || typingRef.current) return;
      try {
        const fresh = await conversationRepository.listMessages(sessionId);
        const current = messagesRef.current.filter((m) => !m.id.startsWith("pending-"));
        if (typingRef.current) return;
        if (fresh.length !== current.length || fresh[fresh.length - 1]?.id !== current[current.length - 1]?.id) {
          setMessages(fresh);
          void proactiveRepository.markSeen(sessionId);
        }
      } catch {
        /* try again next time */
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [sessionId, character.isSystem]);

  // Which conversation is on screen. Anything that finishes late for another one is ignored.
  const activeSessionRef = useRef<string | null>(null);
  activeSessionRef.current = session?.id ?? null;

  /** Swaps the screen to another conversation. Nothing from the one being left stays on screen or in the box. */
  async function switchTo(load: () => Promise<{ session: Session; messages: Message[] }>) {
    if (!user || isTyping || switching) return;
    setSwitching(true);
    setSendError(null);
    try {
      const result = await load();
      stopSpeaking();
      setSpeakingId(null);
      pending.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
      setPending([]);
      setDraft("");
      setDrafts([]);
      setLoadError(null);
      setSession(result.session);
      setMessages(result.messages);
      setHistoryOpen(false);
      setMenuOpen(false);
    } catch {
      setSendError("Couldn't switch chats. Check your connection and try again.");
    } finally {
      setSwitching(false);
    }
  }

  const startNewChat = () => user && switchTo(() => startNewConversation(user.id, character));
  const openChat = (id: string) => user && switchTo(() => openConversationById(user.id, character, id));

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
    const sending = pending;
    if ((!text && sending.length === 0) || !session || isTyping) return;

    const historyBeforeSend = messages;
    const optimisticId = `pending-${Date.now()}`;

    setSendError(null);
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        sessionId: session.id,
        role: "user",
        content: text,
        createdAt: new Date().toISOString(),
        attachments: sending.map((item) => ({
          path: item.id,
          name: item.file.name,
          mime: item.file.type || "application/octet-stream",
          size: item.file.size,
          previewUrl: item.previewUrl,
        })),
        feedback: null,
      },
    ]);
    setDraft("");
    setPending([]);
    setIsTyping(true);

    try {
      // Real intelligence when it's actually configured on the server;
      // otherwise this falls back to the mock layer inside sendMessage.
      // Once we've decided to use Gemini, a failure here throws, it never
      // gets silently replaced with a mock reply.
      const useGemini = await isGeminiConfigured();
      const result = await sendMessage({
        session,
        character,
        content: text,
        files: sending.map((item) => item.file),
        history: historyBeforeSend,
        provider: useGemini ? geminiProvider : undefined,
      });
      if (activeSessionRef.current !== session.id) return;
      setMessages((prev) => [
        ...prev.filter((message) => message.id !== optimisticId),
        result.userMessage,
        result.characterMessage,
      ]);
      sending.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
      void loadDrafts(session.id);
    } catch (error) {
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setDraft(text);
      setPending(sending);
      setSendError(error instanceof ProviderError ? error.message : "Couldn't send that message. Try again.");
    } finally {
      setIsTyping(false);
    }
  }

  /** Like / dislike on a reply. Updates instantly, then saves; reverts if saving fails. */
  async function handleFeedback(message: Message, value: MessageFeedback | null) {
    const previous = message.feedback;
    setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, feedback: value } : m)));
    try {
      await setMessageFeedback(message.id, value);
    } catch {
      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, feedback: previous } : m)));
    }
  }

  /** Retry: swaps the latest reply for a fresh answer to the same message. */
  async function handleRetry() {
    if (!session || isTyping) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "character") return;

    stopSpeaking();
    setSpeakingId(null);

    const snapshot = messages;
    setSendError(null);
    setMessages(snapshot.slice(0, -1));
    setIsTyping(true);

    try {
      const useGemini = await isGeminiConfigured();
      const fresh = await regenerateReply({
        session,
        character,
        messages: snapshot,
        provider: useGemini ? geminiProvider : undefined,
      });
      if (activeSessionRef.current !== session.id) return;
      setMessages([...snapshot.slice(0, -1), fresh]);
    } catch (error) {
      setMessages(snapshot);
      setSendError(error instanceof ProviderError ? error.message : "Couldn't try that again. Try once more.");
    } finally {
      setIsTyping(false);
    }
  }

  const accent = `hsl(${character.hue}, 50%, 55%)`;

  function shouldShowAvatar(index: number): boolean {
    return messages[index].role === "character" && (index === 0 || messages[index - 1].role !== "character");
  }

  return (
    <div className="atmosphere isolate flex h-dvh flex-col overflow-hidden">
      <ChatBackground characterId={character.id} />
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
        {user && (
          <button
            type="button"
            aria-label="New chat"
            title="New chat"
            disabled={isTyping || switching || loading}
            onClick={() => void startNewChat()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out hover:text-text-primary active:scale-95 disabled:opacity-40"
          >
            <PlusIcon className="h-5 w-5" />
          </button>
        )}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label="More"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-text-tertiary transition duration-fast ease-out hover:text-text-primary active:scale-95"
          >
            <MoreIcon className="h-4 w-4" />
          </button>
          {menuOpen && (
            <>
              <button
                type="button"
                aria-label="Close menu"
                className="fixed inset-0 z-20 cursor-default"
                onClick={() => setMenuOpen(false)}
              />
              <div
                role="menu"
                className="absolute right-0 top-full z-30 mt-2 w-56 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] p-1.5 shadow-[0_12px_34px_var(--shadow-color-strong)]"
              >
                {user && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isTyping || switching || loading}
                      onClick={() => {
                        setMenuOpen(false);
                        void startNewChat();
                      }}
                      className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-body text-text-primary active:scale-[0.98] disabled:opacity-40"
                    >
                      New chat
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setHistoryOpen(true);
                      }}
                      className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-body text-text-primary active:scale-[0.98]"
                    >
                      Previous chats
                    </button>
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setBackgroundOpen(true);
                  }}
                  className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-body text-text-primary active:scale-[0.98]"
                >
                  Chat background
                </button>
                {!character.isSystem && session && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      const next = !proactiveOn;
                      setProactiveOn(next);
                      setMenuOpen(false);
                      const result = await proactiveRepository.setCharacter(character.id, next);
                      if (!result.ok) setProactiveOn(!next);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-body text-text-primary active:scale-[0.98]"
                  >
                    <span>Reminders and check-ins</span>
                    <span className="text-caption font-semibold text-text-tertiary">{proactiveOn ? "On" : "Off"}</span>
                  </button>
                )}
                {!character.isSystem && onReport && session && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onReport(character, session.id);
                    }}
                    className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-body text-coral active:scale-[0.98]"
                  >
                    Report this avatar
                  </button>
                )}
                {character.isSystem && onPickReport && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onPickReport();
                    }}
                    className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-body text-coral active:scale-[0.98]"
                  >
                    Report an avatar
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      {/* Conversation, editorial text, not message bubbles */}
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
                className="text-caption font-medium text-accent"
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
                  className={`flex gap-2 ${previousSameRole ? "mt-1" : "mt-4"} ${
                    isCharacter ? "items-start justify-start" : "items-end justify-end"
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
                    <div
                      className={`flex min-w-0 max-w-[88%] flex-col ${
                        hasBackground
                          ? "rounded-2xl bg-[color-mix(in_srgb,var(--bg-elevated)_88%,transparent)] py-2.5 pr-2 shadow-[0_2px_10px_var(--shadow-color-strong)] backdrop-blur-sm"
                          : ""
                      }`}
                    >
                      <div
                        className="min-w-0 border-l-2 pl-3 text-body leading-relaxed text-text-primary"
                        style={{ borderColor: accent }}
                      >
                        <MessageContent text={message.content} />
                      </div>
                      <MessageActions
                        message={message}
                        characterName={character.name}
                        canSpeak={isSpeechSupported}
                        isSpeaking={speakingId === message.id}
                        canRetry={
                          index === messages.length - 1 &&
                          !isTyping &&
                          messages.slice(0, index).some((m) => m.role === "user")
                        }
                        onSpeak={() => toggleSpeak(message)}
                        onFeedback={(value) => handleFeedback(message, value)}
                        onRetry={handleRetry}
                      />
                    </div>
                  ) : (
                    <div className="flex max-w-[80%] flex-col items-end gap-1.5">
                      {message.attachments.map((attachment) => (
                        <AttachmentView key={attachment.path} attachment={attachment} />
                      ))}
                      {message.content && (
                        <p className="whitespace-pre-wrap break-words rounded-2xl bg-[var(--bg-elevated)] px-3.5 py-2 text-body leading-relaxed text-text-primary">
                          {message.content}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

          {user && !loading && !loadError && !character.isSystem && (
            <ScheduleCards
              drafts={drafts}
              characterName={character.name}
              onChanged={() => session && void loadDrafts(session.id)}
            />
          )}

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

      {/* Composer: floats above the bottom edge, never covers the last message */}
      <ChatComposer
        placeholder={`Message ${character.name}...`}
        draft={draft}
        onDraftChange={setDraft}
        attachments={pending}
        onAddFiles={addFiles}
        onRemoveAttachment={removeAttachment}
        onSend={handleSend}
        disabled={!user || loading || switching || Boolean(loadError)}
        busy={isTyping}
        error={sendError}
      />

      {historyOpen && user && (
        <ChatHistorySheet
          userId={user.id}
          character={character}
          currentId={session?.id ?? null}
          locked={isTyping || switching}
          onOpen={(id) => void openChat(id)}
          onNew={() => void startNewChat()}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {backgroundOpen && (
        <ChatBackgroundSheet characterId={character.id} characterName={character.name} onClose={() => setBackgroundOpen(false)} />
      )}
    </div>
  );
}
