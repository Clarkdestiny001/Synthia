export type MessageRole = "user" | "character";

/** A user's thumbs up/down on a character reply. */
export type MessageFeedback = "like" | "dislike";

/** A file or picture sent with a message. Stored in the private "attachments" bucket. */
export interface Attachment {
  /** Path inside the bucket, always starting with the owner's user id. */
  path: string;
  name: string;
  mime: string;
  size: number;
  /** Only on messages still being sent: a local preview before the upload is done. */
  previewUrl?: string;
}

export interface Session {
  id: string;
  userId: string;
  characterId: string;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  attachments: Attachment[];
  /** Only ever set on character replies. */
  feedback: MessageFeedback | null;
}

/** One conversation in a person's list of chats with a character. */
export interface SessionSummary {
  session: Session;
  /** The last thing said in it, as plain text. */
  preview: string;
  /** When it was last active (its newest message, or when it began). */
  lastAt: string;
  /** False for a chat where the person has not said anything yet, only the greeting. */
  started: boolean;
}
