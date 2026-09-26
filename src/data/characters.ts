import type { PortraitMotif } from "../components/CharacterPortrait";

export interface CharacterPreview {
  id: string;
  name: string;
  tagline: string;
  tag: string;
  /** Hue used to tint the portrait — a character trait, not a brand color. */
  hue: number;
  motif: PortraitMotif;
  featured?: boolean;
  featuredQuote?: string;
}

export const DISCOVER_CHARACTERS: CharacterPreview[] = [
  {
    id: "aria",
    name: "Aria",
    tagline: "Warm and endlessly curious — asks the questions no one else does.",
    tag: "Curious",
    hue: 205,
    motif: "spark",
  },
  {
    id: "kestrel",
    name: "Kestrel",
    tagline: "Sharp-tongued and dry-witted, allergic to small talk.",
    tag: "Witty",
    hue: 190,
    motif: "chevron",
  },
  {
    id: "nova",
    name: "Nova",
    tagline: "A playful explorer who turns every chat into an adventure.",
    tag: "Playful",
    hue: 38,
    motif: "star",
    featured: true,
    featuredQuote: "She turns ordinary conversations into adventures.",
  },
  {
    id: "sable",
    name: "Sable",
    tagline: "Calm and guarded, but fiercely loyal once she trusts you.",
    tag: "Guarded",
    hue: 222,
    motif: "moon",
  },
  {
    id: "wren",
    name: "Wren",
    tagline: "A gentle storyteller who remembers every detail you share.",
    tag: "Gentle",
    hue: 150,
    motif: "leaf",
  },
];

export interface ConversationPreview {
  characterId: string;
  lastMessage: string;
  lastActive: string;
}

export const CONTINUE_TALKING: ConversationPreview[] = [
  { characterId: "aria", lastMessage: "That's exactly what I was thinking too.", lastActive: "2h ago" },
  { characterId: "sable", lastMessage: "I've been thinking about what you said.", lastActive: "Yesterday" },
  { characterId: "kestrel", lastMessage: "Fine. Tell me more, then.", lastActive: "3d ago" },
];
