import { useEffect, useRef, useState } from "react";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { BackIcon, MoreIcon } from "../components/icons";
import { ChatComposer, type PendingAttachment } from "../components/ChatComposer";
import { AttachmentView } from "../components/AttachmentView";
import { AvatarSettingsSheet } from "../components/AvatarSettingsSheet";
import {
  avatarSettingsRepository,
  EMPTY_AVATAR_SETTINGS,
  type AvatarSettings,
} from "../characters/avatarSettings.repository";
import type { CharacterPreview } from "../data/characters";
import { useAuth } from "../auth/AuthProvider";
import { getTypingLabel } from "../conversation/mockConversation";
import { openConversation, regenerateReply, sendMessage, setMessageFeedback } from "../conversation/conversation.engine";
import type { Message, MessageFeedback, Session } from "../conversation/conversation.model";
import { geminiProvider, isGeminiConfigured, ProviderError } from "../providers/geminiProvider";
import { isSpeechSupported, speakText, stopSpeaking } from "../voice/speech";
import { MessageActions } from "../components/MessageActions";

const MAX_ATTACHMENTS = 4;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface ConversationScreenProps {
  character: CharacterPreview;
  onBack: () => void;
  /** Opens a chat with Synthia about this avatar. Not offered for platform characters. */
  onReport?: (character: CharacterPreview) => void;
  /** Text already typed in the box when the chat opens. */
  initialDraft?: string;
}

/**
 * Character-first conversation screen. All persistence and reply logic
 * lives in conversation.engine.ts, this component loads a conversation
 * once on open, renders whatever messages come back, and calls
 * `sendMessage` on send. No Supabase calls happen here.
 */
export function ConversationScreen({ character, onBack, onReport, initialDraft }: ConversationScreenProps) {
  const { user } = useAuth();

  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draft, setDraft] = useState(initialDraft ?? "");

  // This person's own notes for this avatar (about them, and how to act).
  const [settings, setSettings] = useState<AvatarSettings>(EMPTY_AVATAR_SETTINGS);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    avatarSettingsRepository
      .get(userId, character.id)
      .then((loaded) => {
        if (!cancelled) setSettings(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId, character.id]);

  async function saveSettings(next: AvatarSettings) {
    if (!userId) throw new Error("Not signed in");
    await avatarSettingsRepository.save(userId, character.id, next);
    setSettings({ aboutMe: next.aboutMe.trim(), instructions: next.instructions.trim() });
  }
  const [isTyping, setIsTyping] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAttachment[]>([]);

  const [speakingId, setSpeakingId] = useState<string | null>(null);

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
    speakText(content, () => setSpeakingId((current) => (current === messageId ? null : current)));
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
        personalization: settings,
      });
      setMessages((prev) => [
        ...prev.filter((message) => message.id !== optimisticId),
        result.userMessage,
        result.characterMessage,
      ]);
      sending.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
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
        personalization: settings,
      });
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
                className="absolute right-0 top-full z-30 mt-2 w-56 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] p-1.5 shadow-[0_12px_34px_rgba(8,16,32,0.3)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setSheetOpen(true);
                  }}
                  className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-body text-text-primary active:scale-[0.98]"
                >
                  Customize {character.name}
                </button>
                {!character.isSystem && onReport && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onReport(character);
                    }}
                    className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-body text-coral active:scale-[0.98]"
                  >
                    Report to Synthia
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
                    <div className="flex min-w-0 max-w-[88%] flex-col">
                      <p
                        className="break-words border-l-2 pl-3 text-body leading-relaxed text-text-primary"
                        style={{ borderColor: accent }}
                      >
                        {message.content}
                      </p>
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
                        <p className="rounded-2xl bg-[var(--bg-elevated)] px-3.5 py-2 text-body leading-relaxed text-text-primary">
                          {message.content}
                        </p>
                      )}
                    </div>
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

      {/* Composer: floats above the bottom edge, never covers the last message */}
      <ChatComposer
        placeholder={`Message ${character.name}...`}
        draft={draft}
        onDraftChange={setDraft}
        attachments={pending}
        onAddFiles={addFiles}
        onRemoveAttachment={removeAttachment}
        onSend={handleSend}
        disabled={!user || loading || Boolean(loadError)}
        busy={isTyping}
        error={sendError}
      />

      {sheetOpen && (
        <AvatarSettingsSheet
          characterName={character.name}
          initial={settings}
          onSave={saveSettings}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  );
}
