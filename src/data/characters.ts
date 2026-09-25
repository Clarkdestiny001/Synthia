export interface CharacterPreview {
  id: string;
  name: string;
  tagline: string;
  /** Hue used to derive a consistent avatar tint — not a brand color. */
  hue: number;
  featured?: boolean;
}

export const DISCOVER_CHARACTERS: CharacterPreview[] = [
  {
    id: "aria",
    name: "Aria",
    tagline: "Warm and endlessly curious — asks the questions no one else does.",
    hue: 205,
  },
  {
    id: "kestrel",
    name: "Kestrel",
    tagline: "Sharp-tongued and dry-witted, allergic to small talk.",
    hue: 190,
  },
  {
    id: "nova",
    name: "Nova",
    tagline: "A playful explorer who turns every chat into an adventure.",
    hue: 38,
    featured: true,
  },
  {
    id: "sable",
    name: "Sable",
    tagline: "Calm and guarded, but fiercely loyal once she trusts you.",
    hue: 222,
  },
  {
    id: "wren",
    name: "Wren",
    tagline: "A gentle storyteller who remembers every detail you share.",
    hue: 150,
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
