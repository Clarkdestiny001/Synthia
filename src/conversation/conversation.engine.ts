import { conversationRepository } from "./conversation.repository";
import { generateMockReply, getInitialMessages } from "./mockConversation";
import type { Session, Message } from "./conversation.model";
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
    `You are ${context.name}. Speak and respond as this character in first person — never as an assistant describing or explaining them.`,
  ];
  if (context.traits.length > 0) lines.push(`Personality traits: ${context.traits.join(", ")}.`);
  if (context.temperament) lines.push(`Temperament: ${context.temperament}.`);
  if (context.speakingStyle) lines.push(`Speaking style: ${context.speakingStyle}.`);
  if (context.backstory) lines.push(`Backstory: ${context.backstory}`);
  if (context.behavioralRules.length > 0) {
    lines.push(`Rules to always follow: ${context.behavioralRules.join(" ")}`);
  }
  lines.push(
    "Keep replies conversational, natural, and appropriately brief — the way a person actually talks, not a formal essay.",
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
 * One full round trip: persist the user's message, produce a reply — via
 * `provider` if one is supplied, otherwise the isolated mock layer — and
 * persist that reply. This is the only place that decision is made;
 * ConversationScreen just calls this and renders whatever comes back.
 */
export async function sendMessage(params: SendMessageParams): Promise<SendMessageResult> {
  const { session, character, content, history, provider } = params;

  const userMessage = await conversationRepository.addMessage(session.id, "user", content);

  let replyText: string;
  if (provider) {
    const context = buildCharacterContext(character);
    const { text } = await provider.generateReply({
      systemPrompt: buildSystemPrompt(context),
      history: history.map((message) => ({
        role: message.role === "character" ? ("assistant" as const) : ("user" as const),
        content: message.content,
      })),
      userMessage: content,
    });
    replyText = text;
  } else {
    const turnIndex = history.filter((message) => message.role === "user").length;
    replyText = generateMockReply(character.id, turnIndex);
  }

  const characterMessage = await conversationRepository.addMessage(session.id, "character", replyText);

  return { userMessage, characterMessage };
}
