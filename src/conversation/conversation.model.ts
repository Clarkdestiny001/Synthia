export type MessageRole = "user" | "character";

/** A user's thumbs up/down on a character reply. */
export type MessageFeedback = "like" | "dislike";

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
  /** Only ever set on character replies. */
  feedback: MessageFeedback | null;
}
