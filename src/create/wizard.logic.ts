import type { CharacterInput } from "../characters/character.repository";
import { tr } from "../i18n";
import { parseCharacterVoice, parseGender, sameVoice, type CharacterVoice, type Gender } from "../voice/voiceTypes";

/** Pure rules for the six-step character wizard: what each step holds, what is valid, and how it is saved. */

export interface StepInfo {
  key: "identity" | "personality" | "communication" | "background" | "behaviour" | "review";
  label: string;
  title: string;
  subtitle: string;
}

/** Texts are getters, so they follow the current language each time a screen renders. */
function stepInfo(key: StepInfo["key"]): StepInfo {
  return {
    key,
    get label() {
      return tr(`create.step.${key}.label` as const);
    },
    get title() {
      return tr(`create.step.${key}.title` as const);
    },
    get subtitle() {
      return tr(`create.step.${key}.subtitle` as const);
    },
  };
}

export const STEPS: StepInfo[] = (["identity", "personality", "communication", "background", "behaviour", "review"] as const).map(stepInfo);

export interface WizardData {
  name: string;
  avatarUrl: string;
  traits: string[];
  temperament: string;
  speakingStyle: string;
  backstory: string;
  /** Matches the `behavioral_rules` column. The two switches on step 5 simply add or remove their rule here. */
  rules: string[];
  visibility: "private" | "public";
  /** Optional. null means Default, and it is the starting value. */
  voice: CharacterVoice | null;
  /** Optional. "unspecified" is the starting value and is saved as no value. */
  gender: Gender;
}

export const LIMITS = { name: 40, trait: 24, traits: 8, temperament: 80, speakingStyle: 300, backstory: 500, rule: 120, rules: 8, url: 500 };

export const STAY_RULE = "Always stay in character";
export const KIND_RULE = "Keep it kind and respectful";

export function emptyData(): WizardData {
  return { name: "", avatarUrl: "", traits: [], temperament: "", speakingStyle: "", backstory: "", rules: [STAY_RULE, KIND_RULE], visibility: "private", voice: null, gender: "unspecified" };
}

export const TRAIT_SUGGESTIONS = ["Curious", "Warm", "Playful", "Witty", "Calm", "Bold", "Thoughtful", "Supportive", "Funny", "Friendly", "Loyal", "Mysterious"];

export interface PhraseChip {
  label: string;
  phrase: string;
}
/** Quick-add phrases for the speaking style. Choosing one writes the phrase into the speaking style text itself. */
export const TONES: PhraseChip[] = [
  { label: "Warm", phrase: "Warm tone" },
  { label: "Playful", phrase: "Playful tone" },
  { label: "Calm", phrase: "Calm tone" },
  { label: "Direct", phrase: "Direct tone" },
  { label: "Formal", phrase: "Formal tone" },
];
export const PACES: PhraseChip[] = [
  { label: "Slow", phrase: "Slow pace" },
  { label: "Steady", phrase: "Steady pace" },
  { label: "Quick", phrase: "Quick pace" },
];
export const QUIRKS: PhraseChip[] = [
  { label: "Asks questions", phrase: "Asks questions" },
  { label: "Gentle humour", phrase: "Uses gentle humour" },
  { label: "Short replies", phrase: "Keeps replies short" },
  { label: "Uses emojis", phrase: "Uses emojis" },
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function hasPhrase(text: string, phrase: string): boolean {
  return new RegExp(`(^|[.,;\\s])${escapeRegExp(phrase)}($|[.,;\\s])`, "i").test(text);
}

function removePhrase(text: string, phrase: string): string {
  const cleaned = text.replace(new RegExp(`\\s*${escapeRegExp(phrase)}\\s*[.,;]?`, "i"), " ");
  return cleaned.replace(/^[\s.,;]+/, "").replace(/\s{2,}/g, " ").trim();
}

/** Adds the phrase if absent, removes it if present. `sameGroup` phrases are removed first so only one tone or pace stays. */
export function togglePhrase(text: string, phrase: string, sameGroup: string[] = [], max = LIMITS.speakingStyle): string {
  if (hasPhrase(text, phrase)) return removePhrase(text, phrase);
  let base = text;
  for (const other of sameGroup) if (hasPhrase(base, other)) base = removePhrase(base, other);
  const trimmed = base.trim().replace(/[\s.,;]+$/, "");
  const next = trimmed ? `${trimmed}. ${phrase}.` : `${phrase}.`;
  return next.length > max ? text : next;
}

export type StepErrors = Partial<Record<"name" | "avatarUrl" | "traits" | "temperament" | "speakingStyle" | "backstory" | "rules", string>>;

export function isWebAddress(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Friendly problems for one step. An empty object means the step is fine. */
export function validateStep(step: number, data: WizardData): StepErrors {
  const errors: StepErrors = {};
  if (step === 0) {
    const name = data.name.trim();
    if (!name) errors.name = tr("create.err.nameRequired");
    else if (name.length > LIMITS.name) errors.name = tr("create.err.nameTooLong", { max: LIMITS.name, count: name.length });
    const url = data.avatarUrl.trim();
    if (url && (url.length > LIMITS.url || !isWebAddress(url))) errors.avatarUrl = tr("create.err.avatarUrl");
  }
  if (step === 1) {
    if (data.traits.length > LIMITS.traits) errors.traits = tr("create.err.traitsMax", { max: LIMITS.traits });
    if (data.temperament.length > LIMITS.temperament) errors.temperament = tr("create.err.keepUnder", { max: LIMITS.temperament });
  }
  if (step === 2 && data.speakingStyle.length > LIMITS.speakingStyle) errors.speakingStyle = tr("create.err.keepUnder", { max: LIMITS.speakingStyle });
  if (step === 3 && data.backstory.length > LIMITS.backstory) errors.backstory = tr("create.err.storyMax", { max: LIMITS.backstory });
  if (step === 4 && data.rules.length > LIMITS.rules) errors.rules = tr("create.err.rulesMax", { max: LIMITS.rules });
  return errors;
}

/** The first step that still has a problem, or null when the character is ready to create. */
export function firstProblem(data: WizardData): { step: number; errors: StepErrors } | null {
  for (let step = 0; step < 5; step += 1) {
    const errors = validateStep(step, data);
    if (Object.keys(errors).length > 0) return { step, errors };
  }
  return null;
}

export function normalise(data: WizardData): WizardData {
  const dedupe = (items: string[]) => {
    const seen = new Set<string>();
    return items.map((i) => i.trim()).filter((i) => i && !seen.has(i.toLowerCase()) && seen.add(i.toLowerCase()));
  };
  return {
    name: data.name.trim(),
    avatarUrl: data.avatarUrl.trim(),
    traits: dedupe(data.traits),
    temperament: data.temperament.trim(),
    speakingStyle: data.speakingStyle.trim(),
    backstory: data.backstory.trim(),
    rules: dedupe(data.rules),
    visibility: data.visibility,
    voice: data.voice,
    gender: data.gender,
  };
}

/** The exact input the existing character service takes. Same columns as before, nothing new. */
export function toCharacterInput(raw: WizardData): CharacterInput {
  const data = normalise(raw);
  return {
    name: data.name,
    avatarUrl: data.avatarUrl || undefined,
    visibility: data.visibility,
    traits: data.traits,
    speakingStyle: data.speakingStyle || undefined,
    temperament: data.temperament || undefined,
    backstory: data.backstory || undefined,
    behavioralRules: data.rules,
    // Only sent when a voice was chosen, so characters made without one are saved exactly as before.
    ...(data.voice ? { voice: data.voice } : {}),
    ...(data.gender !== "unspecified" ? { gender: data.gender } : {}),
  };
}

export function sameData(a: WizardData, b: WizardData): boolean {
  return JSON.stringify({ ...normalise(a), voice: null }) === JSON.stringify({ ...normalise(b), voice: null }) && sameVoice(a.voice, b.voice);
}

/** Reads wizard data back from stored JSON. Anything missing or the wrong type falls back to the empty value. */
export function parseData(raw: unknown): WizardData {
  const base = emptyData();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const list = (v: unknown, count: number, each: number) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, each)).slice(0, count) : null;
  return {
    name: str(r.name, LIMITS.name),
    avatarUrl: str(r.avatarUrl, LIMITS.url),
    traits: list(r.traits, LIMITS.traits, LIMITS.trait) ?? [],
    temperament: str(r.temperament, LIMITS.temperament),
    speakingStyle: str(r.speakingStyle, LIMITS.speakingStyle),
    backstory: str(r.backstory, LIMITS.backstory),
    rules: list(r.rules, LIMITS.rules, LIMITS.rule) ?? base.rules,
    visibility: r.visibility === "public" ? "public" : "private",
    voice: parseCharacterVoice(r.voice),
    gender: parseGender(r.gender),
  };
}

export function draftLabel(data: WizardData): string {
  return data.name.trim() || tr("create.draft.untitled");
}

/** The unsaved working copy kept on this device, so leaving the screen never loses what was typed. */
export interface LocalWork {
  v: 1;
  draftId: string | null;
  step: number;
  reached: number;
  data: WizardData;
  baseline: WizardData;
}

export function localKey(userId: string): string {
  return `synthia.create-wizard.v1.${userId}`;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function readLocal(storage: StorageLike | null, userId: string): LocalWork | null {
  try {
    const raw = storage?.getItem(localKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.v !== 1) return null;
    const step = Math.min(5, Math.max(0, Number(parsed.step) || 0));
    return {
      v: 1,
      draftId: typeof parsed.draftId === "string" ? parsed.draftId : null,
      step,
      reached: Math.min(5, Math.max(step, Number(parsed.reached) || 0)),
      data: parseData(parsed.data),
      baseline: parseData(parsed.baseline),
    };
  } catch {
    return null;
  }
}

export function writeLocal(storage: StorageLike | null, userId: string, work: LocalWork | null): void {
  try {
    if (!storage) return;
    if (work) storage.setItem(localKey(userId), JSON.stringify(work));
    else storage.removeItem(localKey(userId));
  } catch {
    /* storage can be unavailable (private mode); the wizard still works */
  }
}
