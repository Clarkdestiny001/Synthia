import { conversationRepository } from "./conversation.repository";
import { generateMockReply, getInitialMessages } from "./mockConversation";
import type { Session, Message } from "./conversation.model";
import type { LLMProvider } from "../providers/llm-provider.interface";
import type { CharacterPreview } from "../data/characters";
import type { MemoryExtractor } from "../memory/memory-extractor.interface";
import { getRelevantMemories, recordMemoriesFromTurn } from "../memory/memory.service";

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
  /** What this character remembers about this specific user (relationship-scoped, never global). */
  memories?: string[];
}

export function buildCharacterContext(character: CharacterPreview, memories: string[] = []): CharacterContext {
  return {
    name: character.name,
    traits: character.traits ?? [],
    speakingStyle: character.speakingStyle,
    temperament: character.temperament,
    backstory: character.backstory,
    behavioralRules: character.behavioralRules ?? [],
    memories,
  };
}

/** Memory text is user-derived; keep it to one tidy line before it goes anywhere near a prompt. */
function tidyMemory(content: string): string {
  return content.replace(/\s+/g, " ").trim().slice(0, 300);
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
  const memories = (context.memories ?? []).map(tidyMemory).filter((memory) => memory.length > 0);
  if (memories.length > 0) {
    lines.push(
      "Things you remember about the person you're talking to — background you already know. Bring them up naturally only when relevant, never recite them as a list, and never invent details beyond what is listed here:",
      ...memories.map((memory) => `- ${memory}`)
    );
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
  /** Optional. When supplied, durable memories are extracted periodically
   *  (see EXTRACTION_EVERY_N_USER_MESSAGES) — best-effort and never blocking. */
  extractor?: MemoryExtractor;
}

export interface SendMessageResult {
  userMessage: Message;
  characterMessage: Message;
}

/** v1: look for memories once per this many user messages in a session, not on every message. */
const EXTRACTION_EVERY_N_USER_MESSAGES = 5;

/** How many stored memories to show the extractor so it doesn't restate them. */
const EXTRACTOR_EXISTING_MEMORY_LIMIT = 30;

/**
 * The stretch of conversation extraction should read, or null if it isn't
 * time yet. Counts only *real* user messages: the opening lines openConversation
 * seeds for the demo characters are system-written demo text, not things the
 * user said, so they're excluded from both the count and the window —
 * otherwise a made-up "user" line could be mistaken for a fact about the user.
 */
function getExtractionWindow(character: CharacterPreview, sessionMessages: Message[]): Message[] | null {
  const seedLength = getInitialMessages(character.id, character.name).length;
  const real = sessionMessages.slice(seedLength);

  const userIndexes = real.reduce<number[]>((indexes, message, index) => {
    if (message.role === "user") indexes.push(index);
    return indexes;
  }, []);

  const count = userIndexes.length;
  if (count === 0 || count % EXTRACTION_EVERY_N_USER_MESSAGES !== 0) return null;

  const firstUserIndexOfBatch = userIndexes[count - EXTRACTION_EVERY_N_USER_MESSAGES];
  // One message of lead-in so a user answering the character's question keeps its context.
  return real.slice(Math.max(0, firstUserIndexOfBatch - 1));
}

/**
 * Best-effort memory extraction. Catches everything on purpose: this runs
 * detached from the reply that triggered it, so a failure here can never
 * reach the conversation, and it logs nothing that could contain what the
 * user said.
 */
async function extractAndStoreMemories(params: {
  extractor: MemoryExtractor;
  session: Session;
  character: CharacterPreview;
  window: Message[];
}): Promise<void> {
  const { extractor, session, character, window } = params;

  try {
    const existing = await getRelevantMemories(session.userId, character.id, EXTRACTOR_EXISTING_MEMORY_LIMIT);

    const candidates = await extractor.extract({
      characterName: character.name,
      messages: window.map((message) => ({ role: message.role, content: message.content })),
      existingMemories: existing.map((memory) => memory.content),
    });

    await recordMemoriesFromTurn(session.userId, character.id, candidates);
  } catch {
    console.warn("[memory] extraction skipped this round");
  }
}

/**
 * One full round trip: persist the user's message, produce a reply — via
 * `provider` if one is supplied, otherwise the isolated mock layer — and
 * persist that reply. This is the only place that decision is made;
 * ConversationScreen just calls this and renders whatever comes back.
 *
 * With a provider, what the character remembers about this user is folded
 * into its context first. Every Nth user message, a detached extraction pass
 * may store new memories — it never delays or affects the returned result.
 */
export async function sendMessage(params: SendMessageParams): Promise<SendMessageResult> {
  const { session, character, content, history, provider, extractor } = params;

  const userMessage = await conversationRepository.addMessage(session.id, "user", content);

  let replyText: string;
  if (provider) {
    // Memory improves a reply but isn't required for one: if retrieval fails
    // the character simply answers without it, rather than the whole send
    // failing over something the user never asked for.
    let memories: string[] = [];
    try {
      const relevant = await getRelevantMemories(session.userId, character.id);
      memories = relevant.map((memory) => memory.content);
    } catch {
      console.warn("[memory] retrieval skipped this round");
    }

    const context = buildCharacterContext(character, memories);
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

  if (extractor) {
    const window = getExtractionWindow(character, [...history, userMessage, characterMessage]);
    if (window) {
      // Deliberately not awaited — see extractAndStoreMemories.
      void extractAndStoreMemories({ extractor, session, character, window });
    }
  }

  return { userMessage, characterMessage };
}
