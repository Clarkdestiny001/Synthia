import { conversationRepository } from "./conversation.repository";
import type { Message, Session } from "./conversation.model";
import { generatedImageCaption } from "../chat/chat.logic";

export interface GeneratedImageResult {
  userMessage: Message;
  characterMessage: Message;
}

/**
 * Makes a picture from what the person asked and saves it into the conversation: their own words as their
 * message, the picture as an attachment on the character's message. Uses the same attachments bucket and
 * message format as uploads, so nothing in the database changes. Generated pictures are told apart from
 * uploads by role (character, not user) and by the file name made in base64ToFile.
 * If anything fails, nothing stays behind (no half saved request, no orphaned file), and nothing pretends a
 * picture exists.
 */
export async function sendGeneratedImage(params: {
  session: Session;
  /** What the picture should show. */
  prompt: string;
  /** What the person actually typed, saved as their message. */
  requestText: string;
  generate: (prompt: string) => Promise<File>;
}): Promise<GeneratedImageResult> {
  const { session, prompt, requestText, generate } = params;

  const file = await generate(prompt);
  const attachments = await conversationRepository.uploadAttachments(session.userId, [file]);

  let userMessage: Message | null = null;
  try {
    userMessage = await conversationRepository.addMessage(session.id, "user", requestText);
    const characterMessage = await conversationRepository.addMessage(
      session.id,
      "character",
      generatedImageCaption(prompt),
      attachments
    );
    await conversationRepository.touchSession(session.id).catch(() => undefined);
    return { userMessage, characterMessage };
  } catch (error) {
    if (userMessage) await conversationRepository.deleteMessage(userMessage.id).catch(() => undefined);
    await conversationRepository.removeAttachments(attachments);
    throw error;
  }
}

/** The person asked for a picture without saying what of. Saves their message and the short question back. */
export async function sendImageClarification(params: {
  session: Session;
  requestText: string;
  question: string;
}): Promise<GeneratedImageResult> {
  const { session, requestText, question } = params;
  const userMessage = await conversationRepository.addMessage(session.id, "user", requestText);
  try {
    const characterMessage = await conversationRepository.addMessage(session.id, "character", question);
    await conversationRepository.touchSession(session.id).catch(() => undefined);
    return { userMessage, characterMessage };
  } catch (error) {
    await conversationRepository.deleteMessage(userMessage.id).catch(() => undefined);
    throw error;
  }
}
