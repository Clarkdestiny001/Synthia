export type MemoryKind =
  | "fact"
  | "preference"
  | "interest"
  | "routine"
  | "goal"
  | "project"
  | "relationship"
  | "event"
  | "upcoming"
  | "interaction"
  | "other";

/** Kept so the older, unused extractor files still compile. New code uses MemoryKind. */
export type MemoryType = MemoryKind;

export const MEMORY_KINDS: { value: MemoryKind; label: string }[] = [
  { value: "fact", label: "About you" },
  { value: "preference", label: "Likes and preferences" },
  { value: "interest", label: "Interests" },
  { value: "routine", label: "Habits and routines" },
  { value: "goal", label: "Goals" },
  { value: "project", label: "Projects" },
  { value: "relationship", label: "People" },
  { value: "event", label: "Events" },
  { value: "upcoming", label: "Coming up" },
  { value: "interaction", label: "How to talk to you" },
  { value: "other", label: "Other" },
];

export function kindLabel(kind: MemoryKind): string {
  return MEMORY_KINDS.find((item) => item.value === kind)?.label ?? "Other";
}

export type MemorySource = "conversation" | "import" | "manual";

/** One thing a character remembers. It belongs to exactly one character. */
export interface Memory {
  id: string;
  userId: string;
  /** The character that owns this memory. Only it can use it, unless the memory is shared. */
  characterId: string;
  content: string;
  kind: MemoryKind;
  /** 1 (small detail) to 5 (central to who you are). */
  importance: number;
  confidence: number;
  mentionCount: number;
  source: MemorySource;
  lastConfirmedAt: string;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Older shape, kept only for the unused extractor files. */
export interface MemoryInput {
  content: string;
  memoryType: MemoryKind;
  importance: number;
  confidence: number;
}

export interface NewMemory {
  characterId: string;
  content: string;
  kind: MemoryKind;
  importance: number;
  source: MemorySource;
}

/** A character the person can own or share memories with. */
export interface MemoryCharacter {
  id: string;
  name: string;
  avatarUrl: string | null;
  isSystem: boolean;
}

export interface MemoryShare {
  memoryId: string;
  recipientCharacterId: string;
}

/** A short summary of one chat, kept so a character can pick the conversation up again. */
export interface ConversationNote {
  sessionId: string;
  characterId: string;
  summary: string;
  openThreads: string[];
  updatedAt: string;
}

export interface ImportCandidate {
  content: string;
  kind: MemoryKind;
  importance: number;
  /** A heavy topic. The review screen marks it so the person decides knowingly. */
  sensitive: boolean;
}
