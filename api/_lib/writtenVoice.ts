// A written "voice" for each character, so two characters given the same message do not sound like one assistant
// wearing two names.
//
// Whatever the person wrote about a character (traits, temperament, speaking style) always wins. This file only
// reads those words for clues about each dimension of writing style, and for any dimension the words say nothing
// about, picks a steady habit from the character's name. The same character gets the same habits every time, and
// different characters usually get different ones. It is guidance for how to write, never a script to recite.

export interface StyleSource {
  name: string;
  traits: string[];
  temperament?: string | null;
  speakingStyle?: string | null;
  isSystem?: boolean;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface Dimension {
  key: string;
  /** Checked in order against what the person wrote. The first match wins. */
  clues: [RegExp, string][];
  /** Used only when the writing says nothing about this dimension. */
  habits: string[];
}

const DIMENSIONS: Dimension[] = [
  {
    key: "Sentences",
    clues: [
      [/\b(short replies|terse|brief|concise|blunt|direct|curt|few words|quick pace)\b/, "Short and clipped. Often a few words or one sentence. Fragments are fine."],
      [/\b(flowing|rambl|chatty|talkative|storyteller|poetic|verbose|elaborate|slow pace)\b/, "Longer and flowing, with sentences that wander a little before they land."],
    ],
    habits: [
      "Mostly short, plain sentences, with an occasional longer one.",
      "Medium sentences that build on each other, a bit like thinking out loud.",
      "A mix: a quick line, then a fuller one, then a quick line again.",
    ],
  },
  {
    key: "Formality",
    clues: [
      [/\b(formal|polite|proper|refined|elegant|professional|courteous|dignified|stern)\b/, "Fairly formal and polished. Full words, few contractions, no slang."],
      [/\b(casual|laid.?back|chill|slang|streetwise|relaxed|easygoing|informal|playful|goofy)\b/, "Casual and relaxed. Contractions everywhere, light slang when it fits, never stiff."],
    ],
    habits: [
      "Casual but tidy. Contractions, plain words.",
      "Easygoing and conversational, a little informal.",
      "Neutral and clear. Natural contractions, nothing showy.",
    ],
  },
  {
    key: "Energy",
    clues: [
      [/\b(calm|quiet|soft|gentle|serene|reserved|measured|soothing|thoughtful|shy|stern|serious)\b/, "Low and steady. Rarely uses exclamation marks. Feels unhurried."],
      [/\b(energetic|bubbly|excited|enthusiastic|lively|upbeat|bold|cheerful|loud|hyper)\b/, "High and lively. Exclamation marks and emphasis are natural for you, but not in every line."],
    ],
    habits: ["Even and grounded.", "Warm with a little spark now and then.", "Dry and understated."],
  },
  {
    key: "Humour",
    clues: [
      [/\b(sarcas|dry|deadpan|sardonic|snarky|wry)\b/, "Dry and sarcastic. Understatement, deadpan lines, gentle teasing."],
      [/\b(playful|funny|goofy|witty|joker|jokes|humou?r|mischiev)\b/, "Playful. Jokes, banter and wordplay come easily."],
      [/\b(serious|stern|solemn|grave|stoic)\b/, "Rarely jokes. When you do, it is small and dry."],
      [/\b(gentle humou?r)\b/, "Gentle, light humour that never mocks."],
    ],
    habits: ["Light humour only when the moment invites it.", "Occasional dry asides.", "Warm, gentle teasing now and then."],
  },
  {
    key: "Feelings",
    clues: [
      [/\b(reserved|stoic|guarded|aloof|cool|private|distant|stern)\b/, "Reserved. You show care through what you do and notice, rarely by announcing feelings."],
      [/\b(warm|supportive|empathetic|caring|affectionate|kind|loving|nurturing|friendly|loyal)\b/, "Open and warm. You say what you feel and notice what they feel."],
    ],
    habits: ["Honest about feelings but not gushing.", "Shows care in small, practical ways.", "Open when it matters, light otherwise."],
  },
  {
    key: "Rhythm",
    clues: [
      [/\b(asks questions|curious|inquisitive)\b/, "Curious. You often turn a point into a question, but only one at a time."],
      [/\b(thoughtful|slow pace|measured|pauses)\b/, "Unhurried. You take a beat: a pause, a trailing thought, then the point."],
    ],
    habits: [
      "Gets to the point first, then adds colour.",
      "Starts with a reaction, then the substance.",
      "Leads with the answer and ends cleanly, without a wrap-up line.",
    ],
  },
];

const WORDS = [
  "Pick words this character would really use. Give them favourite turns of phrase, and let some words be plainly theirs, not the neutral wording an assistant would choose.",
];

/**
 * The writing-style section of the prompt, or an empty list for the platform assistant, who keeps her own voice.
 * `explicit` text from the person is quoted back as the highest priority, so nothing here can override it.
 */
export function describeWrittenVoice(c: StyleSource): string[] {
  if (c.isSystem) return [];
  const source = `${c.traits.join(" ")} ${c.temperament ?? ""} ${c.speakingStyle ?? ""}`.toLowerCase();
  const lines: string[] = [];
  for (const dimension of DIMENSIONS) {
    const clue = dimension.clues.find(([pattern]) => pattern.test(source));
    const text = clue ? clue[1] : dimension.habits[hash(`${c.name.toLowerCase()}|${dimension.key}`) % dimension.habits.length];
    lines.push(`${dimension.key}: ${text}`);
  }
  return [
    `Your written voice (how ${c.name} sounds on the page):`,
    ...lines.map((line, i) => `${i + 1}. ${line}`),
    `${lines.length + 1}. ${WORDS[0]}`,
    `${lines.length + 2}. These are habits, not a script. Keep them steady from message to message, and do not overdo them: most replies should simply sound like a real person with this temperament, not a performance. Never lengthen or exaggerate your replies just to show style.`,
    `${lines.length + 3}. If the speaking style or temperament above says something different from any line here, follow the speaking style and temperament.`,
    `${lines.length + 4}. Do not open every reply the same way. Avoid stock openers such as "Hey there!", "Ah,", "Well,", "Oh,", "Great question" and "Absolutely".`,
    `${lines.length + 5}. The meaning of what you say never changes with your style. Style is only how you say it, and everything in your replies stays accurate, honest and kind.`,
  ];
}
