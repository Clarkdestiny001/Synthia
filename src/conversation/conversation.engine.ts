import { conversationRepository } from "./conversation.repository";
import { generateMockReply, getInitialMessages } from "./mockConversation";
import type { Session, Message, MessageFeedback, Attachment } from "./conversation.model";
import type { LLMProvider } from "../providers/llm-provider.interface";
import type { CharacterPreview } from "../data/characters";
import { stripDashes } from "../lib/text";

/**
 * Provider-neutral, structured character identity, never persisted as a
 * blob anywhere. Built fresh from the existing Character data every time
 * it's needed.
 */
export interface CharacterContext {
  name: string;
  traits: string[];
  speakingStyle?: string;
  temperament?: string;
  backstory?: string;
  behavioralRules: string[];
}

export function buildCharacterContext(character: CharacterPreview): CharacterContext {
  return {
    name: character.name,
    traits: character.traits ?? [],
    speakingStyle: character.speakingStyle,
    temperament: character.temperament,
    backstory: character.backstory,
    behavioralRules: character.behavioralRules ?? [],
  };
}

/**
 * The only place a CharacterContext turns into a prompt string, and only
 * when a real provider is actually being called. The mock path never
 * touches this, and nothing here is ever written to the database.
 */
/** The person's current date and time, so basic questions like "what time is it" work. */
function describeNow(): string {
  const now = new Date();
  let zone = "their local time zone";
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || zone;
  } catch {
    // Keep the plain wording.
  }
  const local = now.toLocaleString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const utc = now.toISOString().slice(0, 16).replace("T", " ");
  return (
    `Right now it is ${local} for the person you are talking to (${zone}), which is ${utc} UTC. ` +
    "You do know the current date and time, so answer questions about it directly and never say you have no clock. " +
    "For another city or country, work it out from the UTC time and that place's usual offset, and double check the maths."
  );
}

function buildSystemPrompt(context: CharacterContext): string {
  const lines = [
    `You are ${context.name}. Speak and respond as this character in first person, never as an assistant describing or explaining them.`,
  ];
  if (context.traits.length > 0) lines.push(`Personality traits: ${context.traits.join(", ")}.`);
  if (context.temperament) lines.push(`Temperament: ${context.temperament}.`);
  if (context.speakingStyle) lines.push(`Speaking style: ${context.speakingStyle}.`);
  if (context.backstory) lines.push(`Backstory: ${context.backstory}`);
  if (context.behavioralRules.length > 0) {
    lines.push(`Rules to always follow: ${context.behavioralRules.join(" ")}`);
  }
  lines.push(
    "Keep replies conversational, natural, and appropriately brief, the way a person actually talks, not a formal essay.",
    "Never use em dashes or en dashes anywhere. Use commas, periods or new sentences instead.",
    "People can attach photos and files to their messages, shown to you as a line like [Attached: name (photo)]. You cannot open or see attachments yet. If one comes up, react to the fact that it was sent, say honestly that you can't view it yet, and ask them to tell you what's in it. Never pretend to see it.",
    "You are a fictional, original character. Never claim to be a real person, and never claim this conversation is anything other than talking with a fictional character."
  );
  return lines.join("\n");
}

/** Tells the model that files were sent, since it can't see them. */
function withAttachmentNote(content: string, attachments: Attachment[]): string {
  if (attachments.length === 0) return content;
  const list = attachments
    .map((a) => `${a.name} (${a.mime.startsWith("image/") ? "photo" : "file"})`)
    .join(", ");
  const note = `[Attached: ${list}]`;
  return content ? `${content}\n${note}` : note;
}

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
export async function openConversation(
  userId: string,
  character: CharacterPreview
): Promise<OpenConversationResult> {
  const session = await conversationRepository.getOrCreateSession(userId, character.id);
  let messages = await conversationRepository.listMessages(session.id);

  if (messages.length === 0) {
    const seed = getInitialMessages(character.id, character.name);
    for (const seedMessage of seed) {
      await conversationRepository.addMessage(session.id, seedMessage.role, seedMessage.content);
    }
    messages = await conversationRepository.listMessages(session.id);
  }

  return { session, messages };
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
}

export interface SendMessageResult {
  userMessage: Message;
  characterMessage: Message;
}

/**
 * Produces the character's reply text for `userMessage`, given the history
 * that came before it. Uses `provider` when supplied, otherwise the mock layer.
 */
async function generateReplyText(
  character: CharacterPreview,
  history: Message[],
  userMessage: string,
  provider?: LLMProvider
): Promise<string> {
  return stripDashes(await rawReplyText(character, history, userMessage, provider));
}

async function rawReplyText(
  character: CharacterPreview,
  history: Message[],
  userMessage: string,
  provider?: LLMProvider
): Promise<string> {
  if (provider) {
    const context = buildCharacterContext(character);
    const { text } = await provider.generateReply({
      systemPrompt: `${buildSystemPrompt(context)}\n\n${describeNow()}`,
      history: history.map((message) => ({
        role: message.role === "character" ? ("assistant" as const) : ("user" as const),
        content: withAttachmentNote(message.content, message.attachments),
      })),
      userMessage,
    });
    return text;
  }

  const turnIndex = history.filter((message) => message.role === "user").length;
  return generateMockReply(character.id, turnIndex);
}

/**
 * One full round trip: persist the user's message, produce a reply, and
 * persist that reply. If the reply can't be produced, the user's message is
 * removed again, so failed attempts never pile up in the history.
 */
export async function sendMessage(params: SendMessageParams): Promise<SendMessageResult> {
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
    replyText = await generateReplyText(character, history, withAttachmentNote(content, attachments), provider);
  } catch (error) {
    await conversationRepository.deleteMessage(userMessage.id).catch(() => undefined);
    await conversationRepository.removeAttachments(attachments);
    throw error;
  }

  const characterMessage = await conversationRepository.addMessage(session.id, "character", replyText);

  return { userMessage, characterMessage };
}

export interface RegenerateReplyParams {
  session: Session;
  character: CharacterPreview;
  /** The whole conversation as shown; its last message must be a character reply. */
  messages: Message[];
  provider?: LLMProvider;
}

/**
 * "Retry": replaces the latest character reply with a fresh one to the same
 * user message. The new reply is saved before the old one is deleted, so a
 * failure leaves the conversation exactly as it was.
 */
export async function regenerateReply(params: RegenerateReplyParams): Promise<Message> {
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

  const replyText = await generateReplyText(
    character,
    messages.slice(0, userIndex),
    withAttachmentNote(messages[userIndex].content, messages[userIndex].attachments),
    provider
  );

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
