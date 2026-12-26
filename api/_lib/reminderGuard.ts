// Keeps reminders tied to what the person says in THIS chat.
//
// Why this exists: a stored note such as "wants a reminder to check X" is old data. It must never become the subject
// or the time of a new reminder, and a short reply like "can you do it" must only ever point at a request that is
// visible in the chat. Everything here is a pure function so it can be tested without a network.

const REMINDER_WORD = /\bremind(?:er|ers|ed|s|ing)?\b/i;

/** A memory note, thread or sentence that is about a reminder request. Such notes are handled by the reminder feature, not by memory. */
export function isReminderNote(text: string): boolean {
  return REMINDER_WORD.test(text);
}

/** The person points back at an older reminder on purpose ("my reminder from before", "same reminder again"). */
const OLD_REMINDER_REFERENCE =
  /\b(?:remind(?:er|ers)?)\b[^.?!\n]{0,40}\b(?:earlier|before|again|last time|from (?:last|before|earlier)|you remember)\b|\b(?:same|that|my old|my earlier|the earlier|the old) remind(?:er|ers)?\b/i;

export function refersToOldReminder(message: string): boolean {
  return OLD_REMINDER_REFERENCE.test(message);
}

/** Drops reminder notes from the memory rows handed to the prompt, unless the person deliberately asks about an old reminder. */
export function withoutReminderNotes<T extends { content: string }>(rows: T[], latestUserMessage: string): T[] {
  if (refersToOldReminder(latestUserMessage)) return rows;
  return rows.filter((row) => !isReminderNote(row.content));
}

/** Removes the sentences that talk about a reminder request from a summary, and the open threads that do. */
export function stripReminderSentences(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !isReminderNote(sentence))
    .join(" ")
    .trim();
}

// ---------------------------------------------------------------------------
// Checking a drafted reminder against the visible chat
// ---------------------------------------------------------------------------
const STOP = new Set(
  "the and for with that this please can could would will you your yours our his her their them they then than from about into onto over out off just like get got its set make some any all not but are was were has had have been being who whom what when where why how remind reminder reminders reminded tell let say said".split(
    " "
  )
);

function stems(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 3 || STOP.has(word)) continue;
    out.add(word.slice(0, 4));
  }
  return out;
}

/**
 * The title of a drafted reminder has to come from the chat the person can see: their own recent messages, or the
 * character's last message when it made an offer they just accepted. At least half of its meaningful words must
 * appear there. A subject that only exists in a stored note shares almost nothing with the chat and is refused.
 */
export function titleIsGrounded(title: string, recentUserMessages: string[], lastCharacterMessage: string | null): boolean {
  const wanted = stems(title);
  if (wanted.size === 0) return false;
  const seen = stems([...recentUserMessages, lastCharacterMessage ?? ""].join(" "));
  let hit = 0;
  for (const stem of wanted) if (seen.has(stem)) hit += 1;
  return hit / wanted.size >= 0.5;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, sixty: 60,
};
const RELATIVE =
  /\bin\s+(half an?|a quarter of an?|\d+(?:\.\d+)?|[a-z]+(?:-[a-z]+)?)\s*(minutes?|mins?|hours?|hrs?)\b/i;
const ABSOLUTE_CUE =
  /\b(?:\d{1,2}(?::\d{2})?\s?(?:am|pm)|\d{1,2}:\d{2}|tomorrow|tonight|next|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|at \d)/i;

/** "in five minutes" gives 300000. Null when the text has no relative delay. */
export function relativeDelayMs(text: string): number | null {
  const match = RELATIVE.exec(text);
  if (!match) return null;
  const raw = match[1].toLowerCase();
  const unit = /^h/i.test(match[2]) ? 3_600_000 : 60_000;
  if (raw.startsWith("half")) return unit === 3_600_000 ? 1_800_000 : 30_000;
  if (raw.startsWith("a quarter")) return unit === 3_600_000 ? 900_000 : 15_000;
  const amount = /^\d/.test(raw) ? Number(raw) : NUMBER_WORDS[raw];
  if (!Number.isFinite(amount) || amount === undefined || amount <= 0 || amount > 48) return null;
  return Math.round(amount * unit);
}

/** The delay the person asked for most recently, looking at their last three messages. Null if they gave a clock time or none. */
export function requestedDelayMs(recentUserMessages: string[]): number | null {
  for (const message of recentUserMessages.slice(-3).reverse()) {
    const delay = relativeDelayMs(message);
    if (delay !== null) return delay;
    if (ABSOLUTE_CUE.test(message)) return null;
  }
  return null;
}

/** The current time on the person's own clock as YYYY-MM-DDTHH:MM. */
export function localNow(now: Date, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  } catch {
    return null;
  }
}

function addMinutes(local: string, ms: number): string {
  return new Date(Date.parse(`${local}:00Z`) + ms).toISOString().slice(0, 16);
}

export type ReminderCheck = { ok: true; sendAtLocal: string; corrected: boolean } | { ok: false; reason: "subject_not_in_chat" };

export interface ReminderChat {
  recentUserMessages: string[];
  lastCharacterMessage: string | null;
}

/**
 * Both checks in one place, used before a draft is created.
 * The subject must come from the chat, or the draft is refused. The time is different: when the person counted from
 * now ("in five minutes"), their words decide it, so a time the model worked out slightly wrong is corrected here
 * instead of refused. A refusal would cost another model round, and rounds are where replies get lost.
 */
export function checkReminderAgainstChat(title: string, sendAtLocal: string, chat: ReminderChat, now: Date, timeZone: string): ReminderCheck {
  if (!titleIsGrounded(title, chat.recentUserMessages, chat.lastCharacterMessage)) return { ok: false, reason: "subject_not_in_chat" };
  const delay = requestedDelayMs(chat.recentUserMessages);
  const here = localNow(now, timeZone);
  if (delay !== null && here) {
    const expected = addMinutes(here, delay);
    const gap = Math.abs(Date.parse(`${sendAtLocal}:00Z`) - Date.parse(`${expected}:00Z`));
    if (!(gap <= Math.max(60_000, delay * 0.1))) return { ok: true, sendAtLocal: expected, corrected: true };
  }
  return { ok: true, sendAtLocal, corrected: false };
}

// ---------------------------------------------------------------------------
// The words the person reads after a draft was prepared
// ---------------------------------------------------------------------------
export interface DraftNote {
  kind: "reminder" | "follow_up";
  title: string;
  /** The time that was asked for, on the person's clock: YYYY-MM-DDTHH:MM. */
  requestedLocal: string;
  quietConflict: boolean;
  /** From the database, for example "Sat 26 Dec 08:00". Only when quietConflict. */
  quietEndLabel: string | null;
}

/** 13:05 becomes "1:05 PM". Null when it is not a clock time. */
export function clock12(hh: number, mm: number): string | null {
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
}

function requestedClock(local: string): string {
  const m = /T(\d{2}):(\d{2})$/.exec(local);
  return (m && clock12(Number(m[1]), Number(m[2]))) || local;
}

/** "Sat 26 Dec 08:00" becomes "8:00 AM", with the day when it is not the requested day. */
function quietEndClock(label: string, requestedLocal: string): string {
  const m = /^(\w{3} (\d{1,2}) \w{3}) (\d{2}):(\d{2})$/.exec(label.trim());
  if (!m) return label;
  const time = clock12(Number(m[3]), Number(m[4]));
  if (!time) return label;
  const sameDay = Number(m[2]) === Number(requestedLocal.slice(8, 10));
  return sameDay ? time : `${m[1]}, ${time}`;
}

const REFUSAL =
  /\b(?:not able|unable|can'?t|cannot|can not|couldn'?t)\b[^.!?\n]{0,40}\bset(?:ting)?\b[^.!?\n]{0,25}\b(?:reminders?|check[- ]?ins?)\b|\bprofile\b[^.!?\n]{0,30}\bnotifications?\b/i;
const MENTIONS_CARD = /\bcard\b|\bconfirm/i;
const MENTIONS_QUIET = /\bquiet\b/i;

function quietPart(draft: DraftNote): string {
  const asked = `You asked for ${requestedClock(draft.requestedLocal)}, but that falls inside your quiet hours, so nothing can be sent then.`;
  return draft.quietEndLabel
    ? `${asked} The card below offers ${quietEndClock(draft.quietEndLabel, draft.requestedLocal)} instead, or you can pick another time. Nothing is saved until you choose on the card.`
    : `${asked} Use the card below to pick another time. Nothing is saved until you choose on the card.`;
}

/** What is true after a draft was prepared: not saved yet, the card decides, and (in quiet hours) which time was asked for. */
export function draftAcknowledgement(draft: DraftNote): string {
  const what = draft.kind === "reminder" ? "a reminder" : "a check-in";
  if (draft.quietConflict) return `I've prepared ${what} for "${draft.title}". ${quietPart(draft)}`;
  return `I've prepared ${what} for "${draft.title}" at ${requestedClock(draft.requestedLocal)}. It is not saved yet: check the card below and tap Confirm.`;
}

/**
 * A model that never saw the tool result (a backup model that took over) can say the opposite of what happened.
 * After a successful draft, a refusal or a reply that never points at the card is replaced by the true statement.
 * A good reply is kept, with the quiet hours fact added when it left it out.
 */
export function reconcileDraftReply(text: string, draft: DraftNote): string {
  if (REFUSAL.test(text) || !MENTIONS_CARD.test(text)) return draftAcknowledgement(draft);
  if (draft.quietConflict && !MENTIONS_QUIET.test(text)) return `${text}\n\n${quietPart(draft)}`;
  return text;
}
