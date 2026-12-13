import { tr } from "../i18n";
import type { TranslationKey } from "../i18n";

/**
 * Display labels for the wizard's fixed chips. The saved values stay English (they are written into the model
 * prompt); only what is shown on screen is translated. Custom values typed by the person are shown as typed.
 */
const LABEL_KEYS: Record<string, TranslationKey> = {
  curious: "create.trait.curious",
  warm: "create.trait.warm",
  playful: "create.trait.playful",
  witty: "create.trait.witty",
  calm: "create.trait.calm",
  bold: "create.trait.bold",
  thoughtful: "create.trait.thoughtful",
  supportive: "create.trait.supportive",
  funny: "create.trait.funny",
  friendly: "create.trait.friendly",
  loyal: "create.trait.loyal",
  mysterious: "create.trait.mysterious",
  direct: "create.chip.direct",
  formal: "create.chip.formal",
  slow: "create.chip.slow",
  steady: "create.chip.steady",
  quick: "create.chip.quick",
  "asks questions": "create.chip.asksQuestions",
  "gentle humour": "create.chip.gentleHumour",
  "short replies": "create.chip.shortReplies",
  "uses emojis": "create.chip.usesEmojis",
};

/** Translated label for a stored trait or chip value, or the raw value when it is custom. */
export function traitLabel(value: string): string {
  const key = LABEL_KEYS[value.trim().toLowerCase()];
  return key ? tr(key) : value;
}

const RULE_KEYS: Record<string, TranslationKey> = {
  "always stay in character": "create.rule.stay",
  "keep it kind and respectful": "create.rule.kind",
};

/** Translated label for the two built-in behaviour rules, or the raw rule when it is custom. */
export function ruleLabel(value: string): string {
  const key = RULE_KEYS[value.trim().toLowerCase()];
  return key ? tr(key) : value;
}
