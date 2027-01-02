import type { PortraitMotif } from "../components/CharacterPortrait";
import type { CharacterVoice, Gender } from "../voice/voiceTypes";

/**
 * The application's one character model. Used for demo/fallback data
 * (character.fallback.ts), real Supabase-backed data (character.service.ts
 * maps DB rows into this same shape), and every screen that renders a
 * character, there is no second character type anywhere in the app.
 */
export interface CharacterPreview {
  id: string;
  name: string;
  tagline: string;
  tag: string;
  /** Hue used to tint the portrait, a character trait, not a brand color. */
  hue: number;
  motif: PortraitMotif;
  featured?: boolean;
  featuredQuote?: string;

  /** Longer personality descriptor shown under the name on the profile screen. */
  descriptor?: string;
  /** Character-written "About" copy, matches the `backstory` column. */
  backstory?: string;
  /** Small set of personality traits, matches the `traits` column. */
  traits?: string[];
  /** Matches the `speaking_style` column. */
  speakingStyle?: string;
  /** Matches the `temperament` column. */
  temperament?: string;
  /** Matches the `behavioral_rules` column, not shown in the UI yet, but carried through so nothing is lost round-tripping to Supabase. */
  behavioralRules?: string[];
  /**
   * Conceptual presence copy for the profile/conversation screens only ,
   * there is no real-time presence data behind this, it's UI flavor.
   */
  presence?: string;

  /** Matches the `avatar_url` column, passed straight through to CharacterPortrait's imageUrl override. */
  avatarUrl?: string;
  /** Matches the `owner_id` column. Absent for the local fallback set. */
  ownerId?: string;
  /** True for platform characters such as Synthia. They cannot be edited and are not listed in Discover. */
  isSystem?: boolean;
  /** Matches the `visibility` column. Absent for the local fallback set. */
  visibility?: "private" | "public";
  /** Matches the `created_at` column. */
  createdAt?: string;
  /** Matches the `voice` column: the device voice chosen for this character, or absent for Default. */
  voice?: CharacterVoice | null;
  /** Matches the `gender` column. Absent or "unspecified" when the creator never chose one. */
  gender?: Gender;
  /** Matches the `retired_at` column. Set when the character has been removed: its chats stay readable, nothing new can be said. */
  retiredAt?: string;
}

export interface ConversationPreview {
  characterId: string;
  lastMessage: string;
  lastActive: string;
}

// Still a small hand-written demo list for now, the real conversation
// history (Supabase `sessions`/`messages`) isn't wired into Home yet.
// Entries simply don't render if their characterId isn't in the current
// character list (see HomeScreen), so this degrades gracefully for real users.
export const CONTINUE_TALKING: ConversationPreview[] = [
  { characterId: "aria", lastMessage: "That's exactly what I was thinking too.", lastActive: "2h ago" },
  { characterId: "sable", lastMessage: "I've been thinking about what you said.", lastActive: "Yesterday" },
  { characterId: "kestrel", lastMessage: "Fine. Tell me more, then.", lastActive: "3d ago" },
];
