import { useCallback, useEffect, useRef, useState } from "react";
import "../styles/chat.css";
import { useDismiss } from "../lib/useDismiss";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { BackIcon, MoreIcon } from "../components/icons";
import { ChatHistorySheet } from "../components/ChatHistorySheet";
import { useT } from "../i18n";
import { RestrictionBanner } from "../safety/safetyNotice";
import { refreshSafety, useSafetyStatus } from "../safety/safetyStore";
import { ChatComposer, type PendingAttachment } from "../components/ChatComposer";
import { removalCopy } from "../characters/removalCopy";
import { AttachmentView } from "../components/AttachmentView";
import { ImageViewer } from "../components/ImageViewer";
import { MessageActions } from "../components/MessageActions";
import { MessageContent } from "../components/MessageContent";
import { splitSources } from "../lib/replySources";
import { messageHasFiles } from "../lib/fileDelivery";
import { ScheduleCards } from "../components/ScheduleCards";
import { proactiveRepository, type Schedule } from "../proactive/proactive.repository";
import { conversationRepository } from "../conversation/conversation.repository";
import type { CharacterPreview } from "../data/characters";
import { useAuth } from "../auth/AuthProvider";
import { UserAvatar } from "../components/UserAvatar";
import { readUserProfile } from "../lib/userProfile";
import { getTypingLabel } from "../conversation/mockConversation";
import {
  openConversation,
  openConversationById,
  previewGreeting,
  startNewConversation,
  sendMessage,
  regenerateReply,
  setMessageFeedback,
} from "../conversation/conversation.engine";
import { sendGeneratedImage, sendImageClarification } from "../conversation/imageMessage";
import type { Message, MessageFeedback, Session } from "../conversation/conversation.model";
import { ProviderError, geminiProvider, isGeminiConfigured } from "../providers/geminiProvider";
import { generateImageFile, isImageGenerationConfigured } from "../providers/imageProvider";
import { deliveryFor, effectiveVoice, isSpeechSupported, speakText, stopSpeaking, type SpeechProblem } from "../voice/speech";
import { IMAGE_CLARIFY_QUESTION, dayLabel, detectImageIntent, formatTime, isNewDay } from "../chat/chat.logic";
import { useVisualViewport } from "../chat/useVisualViewport";

/** A small pencil on a page, the "start a new chat" mark. Local, so the shared icon file stays untouched. */
function NewChatIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

const MAX_ATTACHMENTS = 4;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Remembers the last conversation shown with each character for the life of the page: its messages, the
 * scroll position and any unsent text. Going to the character's profile and back (or out of a chat and
 * back in) then shows the chat at once, where the person left it, while the fresh copy loads quietly
 * behind it. The database stays the source of truth.
 */
interface CachedChat {
  session: Session;
  messages: Message[];
  scrollTop: number | null;
  draft: string;
}
const chatCache = new Map<string, CachedChat>();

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
  /** Tapping the character's avatar or name opens their profile. */
  onOpenProfile?: () => void;
  /** Tells the app which conversation is on screen, so coming back to this chat reopens the same one. */
  onSessionChange?: (sessionId: string) => void;
  /** Called once the starting text has been put in the box, so it is not put there again later. */
  onDraftUsed?: () => void;
}

/**
 * Character-first conversation screen. All persistence and reply logic lives in conversation.engine.ts
 * (and imageMessage.ts for pictures). This component loads a conversation, renders the messages and calls
 * the engine. No Supabase calls happen here.
 */
export function ConversationScreen({
  character,
  onBack,
  onReport,
  onPickReport,
  initialDraft,
  initialSessionId,
  onOpenProfile,
  onSessionChange,
  onDraftUsed,
}: ConversationScreenProps) {
  const { user } = useAuth();
  const { t, tn } = useT();
  const safety = useSafetyStatus();
  // The person's own picture, shown beside their messages. Without one the chat looks exactly as before.
  const myProfile = readUserProfile(user);
  const myPictureUrl = myProfile.avatarUrl;
  const myName = myProfile.name ?? user?.email ?? "";
  const cacheKey = user ? `${user.id}:${character.id}` : "";
  // The remembered chat is used unless a different exact conversation was asked for.
  const found = cacheKey ? chatCache.get(cacheKey) : undefined;
  const [cached] = useState<CachedChat | undefined>(() =>
    found && (!initialSessionId || found.session.id === initialSessionId) ? found : undefined
  );

  const [session, setSession] = useState<Session | null>(cached?.session ?? null);
  const [messages, setMessages] = useState<Message[]>(cached?.messages ?? []);
  const [loading, setLoading] = useState(!cached);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draft, setDraft] = useState(initialDraft || cached?.draft || "");
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAttachment[]>([]);

  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [speakError, setSpeakError] = useState<{ id: string; reason: SpeechProblem } | null>(null);

  // Whether the server really has an image model. Pictures are requested in plain conversation,
  // there is no button. When it is off, a request for a picture says so instead of pretending.
  const [imageAvailable, setImageAvailable] = useState(false);
  const [viewer, setViewer] = useState<{ url: string; name: string } | null>(null);

  // Reminders and check-ins this character has offered and the person has not answered yet.
  const [drafts, setDrafts] = useState<Schedule[]>([]);
  const [proactiveOn, setProactiveOn] = useState(true);

  const scrollRef = useRef<HTMLDivElement>(null);
  const didInitialScroll = useRef(false);
  // Where the chat was scrolled to when the person left it, used once on coming back.
  const restoreTop = useRef<number | null>(cached?.scrollTop ?? null);
  const { height: viewportHeight, keyboardOpen } = useVisualViewport();

  // Stop talking when leaving the chat.
  useEffect(() => () => stopSpeaking(), []);

  useEffect(() => {
    if (!user || character.isSystem) {
      setImageAvailable(false);
      return;
    }
    let cancelled = false;
    void isImageGenerationConfigured().then((ok) => {
      if (!cancelled) setImageAvailable(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, character.isSystem]);

  // Keep the cache current (never with a message that is still being sent).
  useEffect(() => {
    if (!cacheKey || !session) return;
    if (messages.some((m) => m.id.startsWith("pending-"))) return;
    const previous = chatCache.get(cacheKey);
    const keep = previous && previous.session.id === session.id ? previous : null;
    chatCache.set(cacheKey, {
      session,
      messages,
      scrollTop: keep ? keep.scrollTop : null,
      draft: keep ? keep.draft : "",
    });
  }, [cacheKey, session, messages]);

  // Remember the unsent text and where the person had scrolled to.
  useEffect(() => {
    const entry = cacheKey ? chatCache.get(cacheKey) : undefined;
    if (entry && session && entry.session.id === session.id) entry.draft = draft;
  }, [cacheKey, session, draft]);

  function rememberScroll() {
    const entry = cacheKey ? chatCache.get(cacheKey) : undefined;
    const el = scrollRef.current;
    if (entry && el && session && entry.session.id === session.id) entry.scrollTop = el.scrollTop;
  }

  // Tell the app which chat is open (so a return reopens it) and that the starting text was used.
  useEffect(() => {
    if (session) onSessionChange?.(session.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);
  useEffect(() => {
    if (initialDraft) onDraftUsed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    if (tooBig) setSendError(t("chat.err.tooBig"));
    else if (files.length > room) setSendError(tn("chat.err.tooMany", MAX_ATTACHMENTS));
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
    setSpeakError(null);
    speakText(
      content,
      () => setSpeakingId((current) => (current === messageId ? null : current)),
      (reason) => setSpeakError({ id: messageId, reason }),
      {
        // The character's own voice, or the default for its gender. Never a device voice.
        voice: effectiveVoice(character) ?? undefined,
        delivery: deliveryFor({ traits: character.traits, temperament: character.temperament, speakingStyle: character.speakingStyle }),
      }
    );
  }

  function speechErrorText(reason: SpeechProblem): string {
    if (reason === "novoice") return t("speech.err.noVoice");
    if (reason === "language") return t("speech.err.language");
    if (reason === "limit" || reason === "credits") return t("speech.err.busy");
    return t("speech.err.failed");
  }

  function toggleSpeak(message: Message) {
    if (speakingId === message.id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    speakMessage(message.id, splitSources(message.content).body);
  }

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const hadCache = chatCache.has(cacheKey);
    setLoading(!hadCache);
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
        // With a cached copy on screen a failed refresh is silent, the chat is still usable.
        if (!cancelled && !hadCache) setLoadError(t("chat.loadFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character.id, user?.id]);

  // Runs when the number of messages, the newest message, the typing state or the offers change. A quiet
  // refresh that brings the same messages does not move the scroll position.
  const lastMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!didInitialScroll.current && messages.length > 0) {
      didInitialScroll.current = true;
      // Coming back from the character's profile: put the chat exactly where it was.
      if (restoreTop.current != null) {
        el.scrollTop = restoreTop.current;
        restoreTop.current = null;
        return;
      }
      el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
      return;
    }
    el.scrollTo({ top: el.scrollHeight, behavior: didInitialScroll.current ? "smooth" : "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, lastMessageId, isTyping, drafts]);

  // The keyboard opening or closing changes the visible height. Keep the newest message in view
  // (but not on the very first reading of the height, which would undo a restored scroll position).
  const lastViewportHeight = useRef<number | null>(null);
  useEffect(() => {
    const previous = lastViewportHeight.current;
    lastViewportHeight.current = viewportHeight;
    if (previous === null || viewportHeight === null) return;
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
  }, [viewportHeight]);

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
  // A ref, not state: two quick taps on New chat both run before the screen re-renders, and a state flag
  // would still read "not switching" for the second one. The lock makes the second tap do nothing.
  const switchLock = useRef(false);
  async function switchTo(load: () => Promise<{ session: Session; messages: Message[] }>) {
    if (!user || isTyping || switching || switchLock.current) return;
    switchLock.current = true;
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
      didInitialScroll.current = false;
      restoreTop.current = null;
    } catch {
      setSendError(t("chat.err.switch"));
    } finally {
      switchLock.current = false;
      setSwitching(false);
    }
  }

  /**
   * New chat (the pencil). The fresh chat is on screen straight away: the old conversation leaves, the greeting
   * appears and the message box stays locked for the moment it takes to create the session. If anything fails,
   * the conversation you were in comes back exactly as it was, and nothing earlier is ever touched.
   */
  async function startNewChat() {
    if (character.retiredAt) return;
    if (!user || isTyping || switching || switchLock.current) return;
    setMenuOpen(false);
    // Still only the greeting in this chat: it already is the fresh one, so there is nothing to start.
    if (session && messages.length > 0 && !messages.some((m) => m.role === "user" || m.id.startsWith("pending-"))) {
      setHistoryOpen(false);
      return;
    }
    switchLock.current = true;
    setSwitching(true);
    setSendError(null);
    const previous = { session, messages };
    stopSpeaking();
    setSpeakingId(null);
    pending.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
    setPending([]);
    setDraft("");
    setDrafts([]);
    setLoadError(null);
    setHistoryOpen(false);
    setSession(null);
    setMessages(previewGreeting(character));
    didInitialScroll.current = false;
    restoreTop.current = null;
    try {
      const started = await startNewConversation(user.id, character);
      setSession(started.session);
      setMessages(started.messages);
      // The greeting is being saved right behind the screen. When it is saved, the saved copy takes its place.
      started.saved
        ?.then((rows) => {
          if (activeSessionRef.current !== started.session.id) return;
          setMessages((prev) => [...rows, ...prev.filter((m) => !m.id.startsWith("pending-seed-"))]);
        })
        .catch(() => undefined);
    } catch {
      setSession(previous.session);
      setMessages(previous.messages);
      setSendError(t("chat.err.newChat"));
    } finally {
      switchLock.current = false;
      setSwitching(false);
    }
  }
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
      .catch(() => setLoadError(t("chat.loadFailed")))
      .finally(() => setLoading(false));
  }

  async function handleSend() {
    const text = draft.trim();
    const sending = pending;
    if ((!text && sending.length === 0) || !session || isTyping) return;

    // A plain request to draw or generate a picture (never an ordinary message, and never when files are
    // attached) goes to the image maker. Everything else is a normal message below.
    if (text && sending.length === 0 && !character.isSystem) {
      const intent = detectImageIntent(text);
      if (intent.kind !== "none") {
        if (!imageAvailable) {
          setSendError(t("chat.err.imageOff"));
          return;
        }
        if (intent.kind === "generate") void handleImageRequest(text, intent.prompt);
        else void handleImageClarify(text);
        return;
      }
    }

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
      // A paused chat is refused by the database. Look again so the banner appears and say so plainly.
      const blocked = /safety_chat_restriction|chat_restricted/.test(String((error as { message?: unknown })?.message ?? ""));
      void refreshSafety();
      setSendError(blocked ? t("safety.sendBlocked") : error instanceof ProviderError ? error.message : t("chat.err.send"));
    } finally {
      setIsTyping(false);
    }
  }

  function optimisticUser(sessionId: string, id: string, content: string): Message {
    return { id, sessionId, role: "user", content, createdAt: new Date().toISOString(), attachments: [], feedback: null };
  }

  /**
   * The person asked in their own words for a picture. It is made on the server and dropped into the
   * conversation. If it fails, nothing is saved, their text goes back in the box and the error says so.
   */
  async function handleImageRequest(text: string, prompt: string) {
    if (!session || isTyping) return;

    const optimisticId = `pending-${Date.now()}`;
    setSendError(null);
    setMessages((prev) => [...prev, optimisticUser(session.id, optimisticId, text)]);
    setDraft("");
    setIsTyping(true);
    setGenerating(true);

    try {
      const result = await sendGeneratedImage({ session, prompt, requestText: text, generate: generateImageFile });
      if (activeSessionRef.current !== session.id) return;
      setMessages((prev) => [
        ...prev.filter((message) => message.id !== optimisticId),
        result.userMessage,
        result.characterMessage,
      ]);
    } catch (error) {
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setDraft(text);
      setSendError(error instanceof ProviderError ? error.message : t("chat.err.image"));
    } finally {
      setIsTyping(false);
      setGenerating(false);
    }
  }

  /** A picture was asked for without saying what of: save it and ask one short question back. */
  async function handleImageClarify(text: string) {
    if (!session || isTyping) return;

    const optimisticId = `pending-${Date.now()}`;
    setSendError(null);
    setMessages((prev) => [...prev, optimisticUser(session.id, optimisticId, text)]);
    setDraft("");
    setIsTyping(true);

    try {
      const result = await sendImageClarification({ session, requestText: text, question: IMAGE_CLARIFY_QUESTION });
      if (activeSessionRef.current !== session.id) return;
      setMessages((prev) => [
        ...prev.filter((message) => message.id !== optimisticId),
        result.userMessage,
        result.characterMessage,
      ]);
    } catch {
      setMessages((prev) => prev.filter((message) => message.id !== optimisticId));
      setDraft(text);
      setSendError(t("chat.err.send"));
    } finally {
      setIsTyping(false);
    }
  }

  /** Like / dislike on a reply. Updates instantly, then saves; reverts if saving fails. */
  async function handleFeedback(message: Message, value: MessageFeedback | null) {
    if (message.id.startsWith("pending-")) return; // the greeting of a new chat is not saved yet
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
      setSendError(error instanceof ProviderError ? error.message : t("chat.err.retry"));
    } finally {
      setIsTyping(false);
    }
  }

  const accent = `hsl(${character.hue}, 50%, 55%)`;
  const typingText = generating ? t("chat.creatingImage") : getTypingLabel(character.name);
  const openImage = (url: string, name: string) => setViewer({ url, name });

  function shouldShowAvatar(index: number): boolean {
    return messages[index].role === "character" && (index === 0 || messages[index - 1].role !== "character");
  }

  const avatar = (size: string) => (
    <CharacterPortrait
      id={character.id}
      name={character.name}
      hue={character.hue}
      motif={character.motif}
      imageUrl={character.avatarUrl}
      size="sm"
      className={`${size} !rounded-full`}
    />
  );

  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, menuRef, closeMenu);

  const menuItem =
    "flex w-full items-center rounded-xl px-3 py-2.5 text-start text-body text-text-primary active:scale-[0.98] disabled:opacity-40";

  return (
    <div
      className="chat-root atmosphere isolate relative flex h-dvh flex-col overflow-hidden"
      style={viewportHeight ? { height: `${viewportHeight}px` } : undefined}
    >
      <div className="chat-glow -z-[5]" aria-hidden="true" />

      <header className="chrome-surface relative z-10 flex shrink-0 items-center gap-2.5 border-b border-[var(--glass-1-border)] px-2.5 py-2.5 sm:px-6">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("common.back")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out hover:text-text-primary active:scale-95"
        >
          <BackIcon className="h-5 w-5" />
        </button>
        {/* Avatar and name are one button: it opens this character's profile straight away. */}
        <button
          type="button"
          onClick={onOpenProfile}
          disabled={!onOpenProfile}
          aria-label={t("chat.openProfile", { name: character.name })}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-start transition duration-fast ease-out active:opacity-75 disabled:active:opacity-100"
        >
          <span className="relative shrink-0">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-1.5 rounded-full blur-md transition-opacity duration-medium"
              style={{ backgroundColor: accent, opacity: isTyping ? 0.5 : 0 }}
            />
            {avatar("relative !h-10 !w-10")}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-semibold leading-tight text-text-primary">{character.name}</span>
            <span className="flex items-center gap-1.5 truncate text-[0.75rem] text-text-tertiary">
              {isTyping && <span className="breathing-dot h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />}
              <span className="truncate">{isTyping ? typingText : character.presence ?? character.tag}</span>
            </span>
          </span>
        </button>
        {user && !character.retiredAt && (
          <button
            type="button"
            aria-label={t("chat.newChat")}
            title={t("chat.newChat")}
            disabled={isTyping || switching || loading}
            onClick={() => void startNewChat()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out hover:text-text-primary active:scale-95 disabled:opacity-40"
          >
            <NewChatIcon className="h-[1.15rem] w-[1.15rem]" />
          </button>
        )}
        {/* The ref holds the trigger and the menu together: a tap anywhere else closes it, a tap on the trigger toggles it. */}
        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            aria-label={t("chat.actions")}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="flex h-10 w-10 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out hover:text-text-primary active:scale-95"
          >
            <MoreIcon className="h-5 w-5" />
          </button>
          {menuOpen && (
            <>
              <div
                role="menu"
                className="absolute end-0 top-full z-30 mt-2 w-64 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-1.5 shadow-[0_12px_34px_var(--shadow-color-strong)]"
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
                      className={menuItem}
                    >
                      {t("chat.newChat")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setHistoryOpen(true);
                      }}
                      className={menuItem}
                    >
                      {t("chat.previousChats")}
                    </button>
                  </>
                )}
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
                    className={`${menuItem} justify-between gap-2`}
                  >
                    <span className="whitespace-nowrap">{t("chat.reminders")}</span>
                    <span className="text-caption font-semibold text-text-tertiary">{proactiveOn ? t("chat.on") : t("chat.off")}</span>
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
                    className={`${menuItem} !text-coral`}
                  >
                    {t("chat.reportThis")}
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
                    className={`${menuItem} !text-coral`}
                  >
                    {t("profile.reportAvatar")}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      {/* Conversation */}
      <div ref={scrollRef} onScroll={rememberScroll} className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4 sm:px-8">
        <div className="mx-auto flex max-w-2xl flex-col">
          {!user && <p className="mt-8 text-center text-body text-text-secondary">{t("chat.signInToTalk", { name: character.name })}</p>}

          {user && loading && <p className="mt-8 text-center text-body text-text-secondary">{t("chat.loadingConversation")}</p>}

          {user && !loading && loadError && (
            <div className="mt-8 flex flex-col items-center gap-3 text-center">
              <p className="text-body text-text-secondary">{loadError}</p>
              <button type="button" onClick={retryLoad} className="text-caption font-medium text-accent">
                {t("common.retry")}
              </button>
            </div>
          )}

          {user &&
            !loading &&
            !loadError &&
            messages.map((message, index) => {
              const isCharacter = message.role === "character";
              const previousSameRole = index > 0 && messages[index - 1].role === message.role;
              const newDay = isNewDay(index > 0 ? messages[index - 1].createdAt : null, message.createdAt);
              const time = formatTime(message.createdAt);
              const hasText = message.content.trim().length > 0;
              const hasFiles = isCharacter && messageHasFiles(message.content);
              const attachmentList = message.attachments.map((attachment) => (
                <AttachmentView key={attachment.path} attachment={attachment} onOpenImage={openImage} />
              ));

              return (
                <div key={message.id}>
                  {newDay && (
                    <div className="my-3 flex justify-center">
                      <span className="rounded-full border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] px-3 py-0.5 text-[0.7rem] font-medium text-text-tertiary">
                        {dayLabel(message.createdAt)}
                      </span>
                    </div>
                  )}
                  <div
                    className={`flex gap-2 ${previousSameRole && !newDay ? "mt-1.5" : "mt-4"} ${
                      isCharacter ? "items-start justify-start" : "items-end justify-end"
                    }`}
                  >
                    {isCharacter && <div className="h-8 w-8 shrink-0">{shouldShowAvatar(index) && avatar("!h-8 !w-8")}</div>}

                    {isCharacter ? (
                      <div className={`flex min-w-0 max-w-[90%] flex-col items-start ${hasFiles ? "w-full" : ""}`}>
                        <div className={`chat-bubble-char flex min-w-0 max-w-full flex-col gap-2 px-3.5 py-2.5 text-body leading-relaxed text-text-primary ${hasFiles ? "w-full" : ""}`}>
                          {attachmentList}
                          {hasText && <MessageContent text={message.content} />}
                        </div>
                        <div className="mt-0.5 flex w-full items-center justify-between gap-2 ps-1">
                          <MessageActions
                            message={message}
                            characterName={character.name}
                            canSpeak={isSpeechSupported}
                            isSpeaking={speakingId === message.id}
                            speakError={speakError?.id === message.id ? speechErrorText(speakError.reason) : null}
                            canRetry={
                              index === messages.length - 1 &&
                              !isTyping &&
                              message.attachments.length === 0 &&
                              messages.slice(0, index).some((m) => m.role === "user")
                            }
                            onSpeak={() => toggleSpeak(message)}
                            onFeedback={(value) => handleFeedback(message, value)}
                            onRetry={handleRetry}
                          />
                          {time && <span className="shrink-0 pe-1 text-[0.68rem] text-text-tertiary">{time}</span>}
                        </div>
                      </div>
                    ) : (
                      <div className="flex min-w-0 max-w-[90%] flex-col items-end gap-1.5">
                        {attachmentList}
                        {hasText && (
                          <p dir="auto" className="chat-bubble-user max-w-full whitespace-pre-wrap break-words px-3.5 py-2.5 text-body leading-relaxed">
                            {message.content}
                          </p>
                        )}
                        {time && <span className="pe-1 text-[0.68rem] text-text-tertiary">{time}</span>}
                      </div>
                    )}
                    {!isCharacter && myPictureUrl && (
                      <div className="h-8 w-8 shrink-0">
                        {!(previousSameRole && !newDay) && <UserAvatar url={myPictureUrl} name={myName} className="h-8 w-8" />}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

          {user && !loading && !loadError && !character.isSystem && (
            <ScheduleCards drafts={drafts} characterName={character.name} onChanged={() => session && void loadDrafts(session.id)} />
          )}

          {switching && (
            <p role="status" aria-live="polite" className="mt-4 text-center text-[0.75rem] text-text-tertiary">
              {t("chat.gettingReady")}
            </p>
          )}

          {isTyping && (
            <div className="mt-4 flex items-end gap-2" role="status" aria-live="polite">
              <div className="h-8 w-8 shrink-0">{avatar("!h-8 !w-8")}</div>
              <p className="chat-bubble-char flex items-center gap-1.5 px-3.5 py-2.5 text-caption italic text-text-tertiary">
                <span className="breathing-dot h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
                {typingText}
              </p>
            </div>
          )}
        </div>
      </div>

      <RestrictionBanner />
      {character.retiredAt && (
        <p role="status" className="shrink-0 border-t border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3 text-center text-caption text-text-secondary">
          {removalCopy.retiredBanner(character.name)}
        </p>
      )}
      <ChatComposer
        placeholder={character.retiredAt ? removalCopy.retiredPlaceholder : safety.restricted ? t("safety.composer.paused") : t("chat.composer.placeholder", { name: character.name })}
        draft={draft}
        onDraftChange={setDraft}
        attachments={pending}
        onAddFiles={addFiles}
        onRemoveAttachment={removeAttachment}
        onSend={handleSend}
        disabled={!user || loading || switching || Boolean(loadError) || safety.restricted || Boolean(character.retiredAt)}
        busy={isTyping}
        error={sendError}
        keyboardOpen={keyboardOpen}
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

      {viewer && <ImageViewer url={viewer.url} name={viewer.name} onClose={() => setViewer(null)} />}
    </div>
  );
}
