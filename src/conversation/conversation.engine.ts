import { conversationRepository } from "./conversation.repository";
import { generateMockReply, getInitialMessages } from "./mockConversation";
import type { Session, SessionSummary, Message, MessageFeedback } from "./conversation.model";
import type { LLMProvider } from "../providers/llm-provider.interface";
import type { CharacterPreview } from "../data/characters";
import { stripDashes } from "../lib/text";
import { tr } from "../i18n/store";
import { noteExchange } from "../memory/memory.service";

export interface OpenConversationResult {
  session: Session;
  messages: Message[];
}

/**
 * Called when the conversation screen opens. Resolves (or creates) this
 * user's session with this character and loads its real history. A
 * brand-new session is seeded once with the mock layer's opening line(s),
 * persisted like any other message, so the character's greeting is
 * consistent on every future visit instead of being re-rolled each time.
 */
export function openConversation(
  userId: string,
  character: CharacterPreview
): Promise<OpenConversationResult> {
  // The same open asked for twice at once (a double tap, or React running an effect twice in development)
  // shares one run, so the session is not created twice and the greeting is not saved twice.
  const key = `${userId}:${character.id}`;
  const running = openingNow.get(key);
  if (running) return running;
  const job = conversationRepository
    .getOrCreateSession(userId, character.id)
    .then((session) => loadSession(session, character))
    .finally(() => {
      openingNow.delete(key);
    });
  openingNow.set(key, job);
  return job;
}

/** Opens that are in progress right now, by person and character. */
const openingNow = new Map<string, Promise<OpenConversationResult>>();

/** The opening lines a character starts a conversation with. */
function buildSeed(character: CharacterPreview): { role: "character" | "user"; content: string }[] {
  return character.isSystem
    ? [
        {
          role: "character" as const,
          content: tr("greeting.synthia"),
        },
      ]
    : getInitialMessages(character.id, character.name);
}

/** Greetings being saved right now, by conversation, so nobody saves them twice and a send waits for them. */
const seeding = new Map<string, Promise<Message[]>>();

/** Saves a conversation's opening lines, one after the other so they keep their order. Shared if already running. */
function seedSession(session: Session, character: CharacterPreview): Promise<Message[]> {
  const running = seeding.get(session.id);
  if (running) return running;
  const job = (async () => {
    const saved: Message[] = [];
    for (const seedMessage of buildSeed(character)) {
      saved.push(await conversationRepository.addMessage(session.id, seedMessage.role, seedMessage.content));
    }
    return saved;
  })().finally(() => {
    seeding.delete(session.id);
  });
  seeding.set(session.id, job);
  return job;
}

/** The greeting as it can be shown before it is saved. Its ids start with "pending-seed-" until the saved rows replace it. */
export function previewGreeting(character: CharacterPreview, sessionId = ""): Message[] {
  const now = Date.now();
  return buildSeed(character).map((m, index) => ({
    id: `pending-seed-${index}`,
    sessionId,
    role: m.role,
    content: m.content,
    createdAt: new Date(now + index).toISOString(),
    attachments: [],
    feedback: null,
  }));
}

/** Loads a conversation's own messages, seeding the character's greeting once if it has none yet. */
async function loadSession(session: Session, character: CharacterPreview): Promise<OpenConversationResult> {
  // A greeting that is still being saved (a chat that was just started) finishes first, so it is never saved twice.
  const inFlight = seeding.get(session.id);
  if (inFlight) await inFlight.catch(() => undefined);

  let messages = await conversationRepository.listMessages(session.id);
  if (messages.length === 0) messages = await seedSession(session, character);
  return { session, messages };
}

export interface StartedConversation extends OpenConversationResult {
  /**
   * Set when the greeting in `messages` is only on screen so far and is still being saved. It resolves with the
   * saved rows, which replace the on-screen copy. Null when everything shown is already saved.
   */
  saved: Promise<Message[]> | null;
}

/** New chats being started right now, by person and character. */
const startingNow = new Map<string, Promise<StartedConversation>>();

/**
 * New chat: a brand-new conversation with this character, with its own session id and an empty history
 * apart from the character's greeting. Earlier conversations are never touched. The character itself
 * (personality, rules) and the person's profile come from the database on every reply, so they carry over.
 * If the latest conversation is still just the greeting, that one is reused instead of piling up empty chats.
 *
 * The chat is usable as soon as its session exists. The greeting is on screen at once and is saved right
 * behind it (`saved`), instead of the screen waiting for every save and re-read. Asking for the same new chat
 * twice at once shares one run, so it cannot create two sessions or save the greeting twice.
 */
export function startNewConversation(userId: string, character: CharacterPreview): Promise<StartedConversation> {
  const key = `${userId}:${character.id}`;
  const running = startingNow.get(key);
  if (running) return running;
  const job = (async (): Promise<StartedConversation> => {
    const latest = await conversationRepository.getLatestSessionBrief(userId, character.id);
    if (latest && !latest.started) {
      conversationRepository.touchSession(latest.session.id).catch(() => undefined);
      const reopened = await loadSession(latest.session, character);
      return { ...reopened, saved: null };
    }
    const session = await conversationRepository.createSession(userId, character.id);
    return { session, messages: previewGreeting(character, session.id), saved: seedSession(session, character) };
  })().finally(() => {
    startingNow.delete(key);
  });
  startingNow.set(key, job);
  return job;
}

/** Reopens one earlier conversation. Refuses anything that is not this person's chat with this character. */
export async function openConversationById(
  userId: string,
  character: CharacterPreview,
  sessionId: string
): Promise<OpenConversationResult> {
  const session = await conversationRepository.getOwnSession(sessionId, userId, character.id);
  if (!session) throw new Error("conversation_not_found");
  await conversationRepository.touchSession(session.id).catch(() => undefined);
  return loadSession(session, character);
}

/** The person's conversations with this character, newest activity first. */
export function listConversations(userId: string, character: CharacterPreview): Promise<SessionSummary[]> {
  return conversationRepository.listSessionSummaries(userId, character.id);
}

export interface SendMessageParams {
  session: Session;
  character: CharacterPreview;
  content: string;
  /** Files picked with the plus button. Uploaded here, then saved with the message. */
  files?: File[];
  /** History as it stood *before* this message, used both for the mock
   *  turn count and as the provider's conversation history. */
  history: Message[];
  /** Omitted until a real integration exists, the mock layer is used instead. */
  provider?: LLMProvider;
  /** The person's web search choice for this message. */
  webSearch?: "auto" | "on" | "off";
}

export interface SendMessageResult {
  userMessage: Message;
  characterMessage: Message;
}

/** The person's time zone, so the character can answer time questions. */
function localTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Produces the character's reply text for the saved `userMessage`. With a
 * provider, the server builds the prompt and reads the recent chat itself, so
 * only ids are sent. Without one, the mock layer answers.
 */
async function generateReplyText(
  session: Session,
  character: CharacterPreview,
  history: Message[],
  userMessage: Message,
  provider?: LLMProvider,
  webSearch?: "auto" | "on" | "off"
): Promise<string> {
  if (provider) {
    const { text } = await provider.generateReply({
      sessionId: session.id,
      userMessageId: userMessage.id,
      timeZone: localTimeZone(),
      webSearch,
    });
    return stripDashes(text);
  }

  const turnIndex = history.filter((message) => message.role === "user").length;
  return stripDashes(generateMockReply(character.id, turnIndex));
}

/**
 * One full round trip: persist the user's message, produce a reply, and
 * persist that reply. If the reply can't be produced, the user's message is
 * removed again, so failed attempts never pile up in the history.
 */
export async function sendMessage(params: SendMessageParams): Promise<SendMessageResult> {
  const { session, character, content, history, provider, webSearch, files = [] } = params;

  // The greeting of a just-started chat is saved first, so it always sits before this message.
  const greeting = seeding.get(session.id);
  if (greeting) await greeting.catch(() => undefined);

  const attachments = files.length > 0 ? await conversationRepository.uploadAttachments(session.userId, files) : [];

  let userMessage: Message;
  try {
    userMessage = await conversationRepository.addMessage(session.id, "user", content, attachments);
  } catch (error) {
    await conversationRepository.removeAttachments(attachments);
    throw error;
  }

  let replyText: string;
  try {
    replyText = await generateReplyText(session, character, history, userMessage, provider, webSearch);
  } catch (error) {
    await conversationRepository.deleteMessage(userMessage.id).catch(() => undefined);
    await conversationRepository.removeAttachments(attachments);
    throw error;
  }

  const characterMessage = await conversationRepository.addMessage(session.id, "character", replyText);
  // This is now the conversation that opens next time.
  await conversationRepository.touchSession(session.id).catch(() => undefined);
  // Let memory look at the chat in the background. It never affects the conversation.
  noteExchange(session.id, content);

  return { userMessage, characterMessage };
}

export interface RegenerateReplyParams {
  session: Session;
  character: CharacterPreview;
  /** The whole conversation as shown; its last message must be a character reply. */
  messages: Message[];
  provider?: LLMProvider;
  webSearch?: "auto" | "on" | "off";
}

/**
 * "Retry": replaces the latest character reply with a fresh one to the same
 * user message. The new reply is saved before the old one is deleted, so a
 * failure leaves the conversation exactly as it was.
 */
export async function regenerateReply(params: RegenerateReplyParams): Promise<Message> {
  const { session, character, messages, provider, webSearch } = params;

  const last = messages[messages.length - 1];
  if (!last || last.role !== "character") {
    throw new Error("Nothing to retry.");
  }

  let userIndex = -1;
  for (let i = messages.length - 2; i >= 0; i -= 1) {
    if (messages[i].role === "user") {
      userIndex = i;
      break;
    }
  }
  if (userIndex === -1) {
    throw new Error("Nothing to retry.");
  }

  const replyText = await generateReplyText(session, character, messages.slice(0, userIndex), messages[userIndex], provider, webSearch);

  const fresh = await conversationRepository.addMessage(session.id, "character", replyText);
  await conversationRepository.deleteMessage(last.id).catch(() => undefined);
  return fresh;
}

/** Saves (or clears, with null) a like/dislike on a character reply. */
export function setMessageFeedback(messageId: string, feedback: MessageFeedback | null): Promise<void> {
  return conversationRepository.setFeedback(messageId, feedback);
}

/** A short-lived link for showing an attachment in the chat. */
export function getAttachmentUrl(path: string): Promise<string | null> {
  return conversationRepository.getAttachmentUrl(path);
}
