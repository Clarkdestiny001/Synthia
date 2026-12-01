import { conversationRepository } from "./conversation.repository";
import { generateMockReply, getInitialMessages } from "./mockConversation";
import type { Session, Message, MessageFeedback } from "./conversation.model";
import type { LLMProvider } from "../providers/llm-provider.interface";
import type { CharacterPreview } from "../data/characters";

/**
 * Provider-neutral, structured character identity — never persisted as a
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
 * The only place a CharacterContext turns into a prompt string — and only
 * when a real provider is actually being called. The mock path never
 * touches this, and nothing here is ever written to the database.
 */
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
    "You are a fictional, original character. Never claim to be a real person, and never claim this conversation is anything other than talking with a fictional character."
  );
  return lines.join("\n");
}

export interface OpenConversationResult {
  session: Session;
  messages: Message[];
}

/**
 * Called when the conversation screen opens. Resolves (or creates) this
 * user's session with this character and loads its real history. A
 * brand-new session is seeded once with the mock layer's opening line(s),
 * persisted like any other message — so the character's greeting is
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
  /** History as it stood *before* this message — used both for the mock
   *  turn count and as the provider's conversation history. */
  history: Message[];
  /** Omitted until a real integration exists — the mock layer is used instead. */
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
  if (provider) {
    const context = buildCharacterContext(character);
    const { text } = await provider.generateReply({
      systemPrompt: buildSystemPrompt(context),
      history: history.map((message) => ({
        role: message.role === "character" ? ("assistant" as const) : ("user" as const),
        content: message.content,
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
  const { session, character, content, history, provider } = params;

  const userMessage = await conversationRepository.addMessage(session.id, "user", content);

  let replyText: string;
  try {
    replyText = await generateReplyText(character, history, content, provider);
  } catch (error) {
    await conversationRepository.deleteMessage(userMessage.id).catch(() => undefined);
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
    messages[userIndex].content,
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
