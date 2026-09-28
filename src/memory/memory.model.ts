export type MemoryType = "fact" | "preference" | "event" | "relationship" | "other";

export interface Memory {
  id: string;
  userId: string;
  characterId: string;
  content: string;
  memoryType: MemoryType;
  /** 1 (trivial) – 5 (central to who this person is to the character). */
  importance: number;
  /** 0 – 1, how confident the extraction was that this is accurate and durable. */
  confidence: number;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryInput {
  content: string;
  memoryType: MemoryType;
  importance: number;
  confidence: number;
}
