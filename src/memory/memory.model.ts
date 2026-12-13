import { tr } from "../i18n/store";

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

/** Labels are looked up when called, so they follow the interface language. The stored values stay English. */
export function memoryKinds(): { value: MemoryKind; label: string }[] {
  return [
    { value: "fact", label: tr("memory.kind.fact") },
    { value: "preference", label: tr("memory.kind.preference") },
    { value: "interest", label: tr("memory.kind.interest") },
    { value: "routine", label: tr("memory.kind.routine") },
    { value: "goal", label: tr("memory.kind.goal") },
    { value: "project", label: tr("memory.kind.project") },
    { value: "relationship", label: tr("memory.kind.relationship") },
    { value: "event", label: tr("memory.kind.event") },
    { value: "upcoming", label: tr("memory.kind.upcoming") },
    { value: "interaction", label: tr("memory.kind.interaction") },
    { value: "other", label: tr("memory.kind.other") },
  ];
}

export function kindLabel(kind: MemoryKind): string {
  return memoryKinds().find((item) => item.value === kind)?.label ?? tr("memory.kind.other");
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
