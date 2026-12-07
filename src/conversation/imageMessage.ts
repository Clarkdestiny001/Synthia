import { conversationRepository } from "./conversation.repository";
import type { Message, Session } from "./conversation.model";
import { generatedImageCaption, imageRequestText } from "../chat/chat.logic";

export interface GeneratedImageResult {
  userMessage: Message;
  characterMessage: Message;
}

/**
 * Makes a picture from the person's description and saves it into the conversation: their request as
 * their message, the picture as an attachment on the character's message. Uses the same attachments
 * bucket and message format as uploads, so nothing in the database changes. If anything fails, nothing
 * stays behind (no half saved request, no orphaned file).
 */
export async function sendGeneratedImage(params: {
  session: Session;
  prompt: string;
  generate: (prompt: string) => Promise<File>;
}): Promise<GeneratedImageResult> {
  const { session, prompt, generate } = params;

  const file = await generate(prompt);
  const attachments = await conversationRepository.uploadAttachments(session.userId, [file]);

  let userMessage: Message | null = null;
  try {
    userMessage = await conversationRepository.addMessage(session.id, "user", imageRequestText(prompt));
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
