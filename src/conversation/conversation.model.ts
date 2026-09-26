export type MessageRole = "user" | "character";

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
}
