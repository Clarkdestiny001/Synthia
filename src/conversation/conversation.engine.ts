import { conversationRepository } from "./conversation.repository";
import { generateMockReply, getInitialMessages } from "./mockConversation";
import type { Session, SessionSummary, Message, MessageFeedback } from "./conversation.model";
import type { LLMProvider } from "../providers/llm-provider.interface";
import type { CharacterPreview } from "../data/characters";
import { stripDashes } from "../lib/text";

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
): Promise < OpenConversationResult > {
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
const openingNow = new Map < string,
  Promise < OpenConversationResult >> ();

/** Loads a conversation's own messages, seeding the character's greeting once if it has none yet. */
async function loadSession(session: Session, character: CharacterPreview): Promise < OpenConversationResult > {
  let messages = await conversationRepository.listMessages(session.id);
  
    if (messages.length === 0) {
    const seed = character.isSystem
      ? [
          {
            role: "character" as const,
            content:
              "I'm Synthia. I keep every avatar on this platform in line. Got a problem, a complaint, or just need someone fair to talk to? Go ahead.",
          },
        ]
      : getInitialMessages(character.id, character.name);

      getInitialMessages(character.id, character.name);
    for (const seedMessage of seed) {
      await conversationRepository.addMessage(session.id, seedMessage.role, seedMessage.content);
    }
    messages = await conversationRepository.listMessages(session.id);
  }
  
  return { session, messages };
}

/**
 * New chat: a brand-new conversation with this character, with its own session id and an empty history
 * apart from the character's greeting. Earlier conversations are never touched. The character itself
 * (personality, rules) and the person's profile come from the database on every reply, so they carry over.
 * If the latest conversation is still just the greeting, that one is reused instead of piling up empty chats.
 */
export async function startNewConversation(
  userId: string,
  character: CharacterPreview
): Promise < OpenConversationResult > {
  const [latest] = await conversationRepository.listSessionSummaries(userId, character.id, 1);
  if (latest && !latest.started) {
    await conversationRepository.touchSession(latest.session.id).catch(() => undefined);
    return loadSession(latest.session, character);
  }
  const session = await conversationRepository.createSession(userId, character.id);
  return loadSession(session, character);
}

/** Reopens one earlier conversation. Refuses anything that is not this person's chat with this character. */
export async function openConversationById(
  userId: string,
  character: CharacterPreview,
  sessionId: string
): Promise < OpenConversationResult > {
  const session = await conversationRepository.getOwnSession(sessionId, userId, character.id);
  if (!session) throw new Error("conversation_not_found");
  await conversationRepository.touchSession(session.id).catch(() => undefined);
  return loadSession(session, character);
}

/** The person's conversations with this character, newest activity first. */
export function listConversations(userId: string, character: CharacterPreview): Promise < SessionSummary[] > {
  return conversationRepository.listSessionSummaries(userId, character.id);
}

export interface SendMessageParams {
  session: Session;
  character: CharacterPreview;
  content: string;
  /** Files picked with the plus button. Uploaded here, then saved with the message. */
  files ? : File[];
  /** History as it stood *before* this message, used both for the mock
   *  turn count and as the provider's conversation history. */
  history: Message[];
  /** Omitted until a real integration exists, the mock layer is used instead. */
  provider ? : LLMProvider;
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
  provider ? : LLMProvider
): Promise < string > {
  if (provider) {
    const { text } = await provider.generateReply({
      sessionId: session.id,
      userMessageId: userMessage.id,
      timeZone: localTimeZone(),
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
export async function sendMessage(params: SendMessageParams): Promise < SendMessageResult > {
  const { session, character, content, history, provider, files = [] } = params;
  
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
    replyText = await generateReplyText(session, character, history, userMessage, provider);
  } catch (error) {
    await conversationRepository.deleteMessage(userMessage.id).catch(() => undefined);
    await conversationRepository.removeAttachments(attachments);
    throw error;
  }
  
  const characterMessage = await conversationRepository.addMessage(session.id, "character", replyText);
  // This is now the conversation that opens next time.
  await conversationRepository.touchSession(session.id).catch(() => undefined);
  
  return { userMessage, characterMessage };
}

export interface RegenerateReplyParams {
  session: Session;
  character: CharacterPreview;
  /** The whole conversation as shown; its last message must be a character reply. */
  messages: Message[];
  provider ? : LLMProvider;
}

/**
 * "Retry": replaces the latest character reply with a fresh one to the same
 * user message. The new reply is saved before the old one is deleted, so a
 * failure leaves the conversation exactly as it was.
 */
export async function regenerateReply(params: RegenerateReplyParams): Promise < Message > {
  const { session, character, messages, provider } = params;
  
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
  
  const replyText = await generateReplyText(session, character, messages.slice(0, userIndex), messages[userIndex], provider);
  
  const fresh = await conversationRepository.addMessage(session.id, "character", replyText);
  await conversationRepository.deleteMessage(last.id).catch(() => undefined);
  return fresh;
}

/** Saves (or clears, with null) a like/dislike on a character reply. */
export function setMessageFeedback(messageId: string, feedback: MessageFeedback | null): Promise < void > {
  return conversationRepository.setFeedback(messageId, feedback);
}

/** A short-lived link for showing an attachment in the chat. */
export function getAttachmentUrl(path: string): Promise < string | null > {
  return conversationRepository.getAttachmentUrl(path);
}
