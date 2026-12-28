// Long replies: code and file generation, truncation, and continuation.
//
// Everything here is plain text handling with no network and no database, so it can be tested alone.
//
// The problem this solves: a model that runs out of output budget stops mid file. Before, the server
// trimmed the cut off text to the last full sentence (which, inside code, is an arbitrary full stop)
// and presented it as a finished reply. Now:
//   1. Requests that need a long deliverable get a bigger output budget (the "code" tier).
//   2. A reply that hits the limit is continued automatically, a few times, and stitched together.
//   3. If it still is not finished, the saved message says so plainly. It is never passed off as complete.
//   4. If the person then sends "continue", the server recognises the cut off message and continues it.

/** The most automatic continuation calls made after the first one. */
export const MAX_CONTINUATIONS = 3;
/** The whole code reply, all calls included, must finish inside this. Vercel Edge allows 300 seconds. */
export const CODE_DEADLINE_MS = 230_000;
/** One upstream call never waits longer than this, and never longer than the time left. */
export const CODE_CALL_TIMEOUT_MS = 110_000;
/** Do not start another continuation call with less than this left. */
export const MIN_TIME_FOR_CONTINUATION_MS = 35_000;

// ---------------------------------------------------------------------------
// Fences and code detection
// ---------------------------------------------------------------------------
export function fenceCount(text: string): number {
  return (text.match(/```/g) ?? []).length;
}

/** True when the text opens a code block that it never closes. */
export function hasOpenFence(text: string): boolean {
  return fenceCount(text) % 2 === 1;
}

/** The language word of the last code block that is still open, for example "html". */
export function openFenceLanguage(text: string): string {
  const index = text.lastIndexOf("```");
  if (index === -1) return "";
  const line = text.slice(index + 3).split("\n")[0] ?? "";
  // "html index.html" has the language first, then the file name.
  const first = line.trim().split(/[\s:]+/)[0] ?? "";
  return /^[\w+#.-]{0,20}$/.test(first) && !line.includes("`") ? first : "";
}

/** The whole info line of the last code block that is still open, for example "html index.html". */
export function openFenceInfo(text: string): string {
  const index = text.lastIndexOf("```");
  if (index === -1) return "";
  const line = (text.slice(index + 3).split("\n")[0] ?? "").trim();
  return line.length <= 80 && !line.includes("`") ? line : "";
}

/** The code written so far inside the last open code block (everything after its fence line). */
export function openFenceCode(text: string): string {
  const index = text.lastIndexOf("```");
  if (index === -1) return "";
  const rest = text.slice(index + 3);
  const newline = rest.indexOf("\n");
  return newline === -1 ? "" : rest.slice(newline + 1);
}

/**
 * Cheap guess that unfenced text is code: a page of HTML or a script pasted without a fence.
 * Prose has very few of these characters.
 */
export function looksLikeCode(text: string): boolean {
  const sample = text.slice(0, 6000);
  if (sample.length < 80) return false;
  if (/<!doctype html|<html[\s>]|<\/(div|body|head|script|style|section)>/i.test(sample)) return true;
  const marks = (sample.match(/[{};<>=]/g) ?? []).length;
  return marks / sample.length > 0.04;
}

/** A reply is worth continuing when it ends inside code, or is code. Plain prose is not. */
export function isCodeReply(text: string): boolean {
  return hasOpenFence(text) || looksLikeCode(text) || fenceCount(text) >= 2;
}

/**
 * If a prose reply was cut off by the limit, end it at the last full sentence.
 * Code is never touched: cutting code at a full stop breaks it. A closed code block stays whole,
 * and only prose after it can be trimmed.
 */
export function trimToSentence(text: string): string {
  if (hasOpenFence(text)) return text;
  const lastFence = text.lastIndexOf("```");
  if (lastFence !== -1) {
    const end = lastFence + 3;
    return text.slice(0, end) + trimProse(text.slice(end));
  }
  if (looksLikeCode(text)) return text;
  return trimProse(text);
}

function trimProse(text: string): string {
  const matches = [...text.matchAll(/[.!?]["')\]]?(?=\s|$)/g)];
  const last = matches[matches.length - 1];
  if (!last || last.index === undefined) return text;
  const end = last.index + last[0].length;
  return end >= text.length * 0.5 ? text.slice(0, end).replace(/\s+$/, "") : text;
}

// ---------------------------------------------------------------------------
// Which requests need the long output budget
// ---------------------------------------------------------------------------
const CODE_VERBS = "write|build|make|create|generate|develop|code|design|implement|finish|complete|redo|rewrite|convert|recreate|produce";
const CODE_OBJECTS =
  "html|css|javascript|typescript|python|java|react|vue|svelte|sql|php|website|web ?site|web ?page|webpage|landing page|portfolio|app|application|game|calculator|dashboard|component|script|program|bot|api|backend|frontend|template|code|project|full file|whole file|entire file";
const CODE_REQUEST = new RegExp(`\\b(${CODE_VERBS})\\b[\\s\\S]{0,80}\\b(${CODE_OBJECTS})\\b`, "i");
const EDIT_VERBS = /\b(fix|update|refactor|change|add|improve|convert|rewrite|debug|complete|finish|redo|expand|extend)\b/i;

/** True when the message asks for code or a whole file, so the answer can be long. */
export function isCodeRequest(message: string): boolean {
  const text = message.trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words >= 3 && CODE_REQUEST.test(text)) return true;
  // Someone pasted code and wants it changed: the answer is usually the whole file again.
  if (fenceCount(text) >= 2 && EDIT_VERBS.test(text)) return true;
  return false;
}

const FOLLOW_UP_VERBS =
  /\b(again|retry|try|redo|rewrite|regenerate|fix|change|update|add|remove|make|improve|another|different|version|bigger|better|instead|fresh|new one|from scratch|working|works?)\b/i;

/**
 * A short follow up right after a reply that held code or files ("try again", "make it blue", "add a footer").
 * On its own words it looks like small talk and would get the small output budget, so the code that came just
 * before decides. Questions that only ask about the code are not caught, they get an ordinary short answer.
 */
export function isCodeFollowUp(message: string, previousReply: string | null | undefined): boolean {
  if (!previousReply) return false;
  const text = message.trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words === 0 || words > 30) return false;
  if (!(fenceCount(previousReply) >= 2 || hasOpenFence(previousReply))) return false;
  return FOLLOW_UP_VERBS.test(text);
}

const CONTINUE_REQUEST =
  /\b(continue|carry on|keep going|go on|go ahead|finish( it| this| that| up| the \w+)?|you (stopped|cut off|got cut|didn'?t finish|did not finish|stopped halfway|stopped midway)|stopped (halfway|midway|there|again)|cut (off|short)|complete (it|this|that|the \w+)|the rest|rest of (it|the code|the file|the \w+)|continue from|what happened|more)\b/i;

/** A short follow up that asks for the unfinished part, not a new topic. */
export function isContinueRequest(message: string): boolean {
  const text = message.trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  return words > 0 && words <= 15 && CONTINUE_REQUEST.test(text);
}

// ---------------------------------------------------------------------------
// The cut off note. This is what keeps a truncated reply from passing as finished.
// The note is part of the saved message text, so it needs no database change.
// ---------------------------------------------------------------------------
const NOTE_PLAIN = '⚠️ Cut off. This reply stopped before it was finished, so what is above is incomplete. Send "continue" and I will pick up from where it stopped.';
const NOTE_CODE =
  '⚠️ Cut off in a code block. The code above stops partway and is not complete. Send "continue" and I will pick up from where it stopped.';
/** No longer added to new replies (people should not hear about providers). Kept so older saved messages still count as cut off. */
const NOTE_BACKUP = " A backup model answered this time, so it may run out of room sooner than usual. Trying again a little later can work better.";

/** Ends a reply that could not be completed: closes any open code block and adds the plain warning. */
export function markTruncated(text: string, _options: { backup?: boolean } = {}): string {
  const open = hasOpenFence(text);
  const body = text.replace(/\s+$/, "") + (open ? "\n```" : "");
  return `${body}\n\n${open ? NOTE_CODE : NOTE_PLAIN}`;
}

/**
 * Takes the cut off note off a saved message. With `reopen` the code block the note closed is opened
 * again, so the text is exactly what the model had written when it was stopped.
 */
export function stripCutNote(content: string, options: { reopen?: boolean } = {}): { text: string; wasCut: boolean } {
  for (const note of [NOTE_CODE, NOTE_PLAIN]) {
    const at = content.lastIndexOf(note);
    if (at === -1) continue;
    const tail = content.slice(at + note.length);
    if (tail !== "" && tail !== NOTE_BACKUP) continue;
    let text = content.slice(0, at).replace(/\s+$/, "");
    if (note === NOTE_CODE && options.reopen && text.endsWith("```")) text = text.slice(0, -3).replace(/\s+$/, "");
    return { text, wasCut: true };
  }
  return { text: content, wasCut: false };
}

/**
 * Looks at the assistant message just before the person's newest message. It counts as cut off when it
 * carries our note, or (for older messages saved before the note existed) ends inside a code block or
 * is a page of HTML that never reaches its closing tag.
 */
export interface CutOff {
  partial: string;
  language: string;
  /** The full fence line of the open block, such as "html index.html", so a continuation keeps the file name. */
  info: string;
  /** The code of the open block written so far. */
  openCode: string;
}

function cutOffOf(partial: string): CutOff {
  return { partial, language: openFenceLanguage(partial), info: openFenceInfo(partial), openCode: openFenceCode(partial) };
}

export function previousCutOff(history: { role: string; content: string }[]): CutOff | null {
  const last = history[history.length - 1];
  if (!last || last.role !== "assistant") return null;
  const stripped = stripCutNote(last.content, { reopen: true });
  if (stripped.wasCut) return cutOffOf(stripped.text);
  const text = last.content;
  const unfinishedPage = /<html[\s>]/i.test(text) && !/<\/html>/i.test(text);
  if (hasOpenFence(text) || unfinishedPage) return cutOffOf(text);
  return null;
}

/** History as the model should see it: no cut off notes, so it never copies them into new replies. */
export function cleanHistoryForModel<T extends { role: string; content: string }>(history: T[]): T[] {
  return history.map((turn) => {
    if (turn.role !== "assistant") return turn;
    const stripped = stripCutNote(turn.content);
    return stripped.wasCut ? { ...turn, content: stripped.text } : turn;
  });
}

// ---------------------------------------------------------------------------
// Continuing and stitching
// ---------------------------------------------------------------------------
/** What the model is told when its reply was cut off. It gets the exact end so it can resume cleanly. */
export function continuationInstruction(partial: string): string {
  const tail = partial.slice(-240);
  return [
    "Your last reply was cut off by a length limit. It stopped right after this text:",
    "<<<",
    tail,
    ">>>",
    "Carry on from exactly that point, even if it is in the middle of a line or a word.",
    "Write only the missing remainder. Do not repeat anything already written, do not start over, and do not add an introduction or a summary.",
    "Do not open a new code fence. Continue the raw text, and when the code is finished close the code block yourself.",
    "Finish the whole job in this reply. If you are running out of room, make the remaining part compact rather than stopping early.",
  ].join("\n");
}

/**
 * Cleans a continuation before it is joined: removes a code fence the model reopened by habit, and drops
 * anything at the start that repeats the end of what was already written.
 */
export function normalizeContinuation(partial: string, continuation: string): string {
  let next = continuation;
  if (hasOpenFence(partial)) next = next.replace(/^\s*```[\w+#.-]*[ \t]*\r?\n/, "");
  return dropOverlap(partial, next);
}

function dropOverlap(partial: string, next: string): string {
  const max = Math.min(partial.length, next.length, 600);
  for (let size = max; size >= 24; size -= 1) {
    if (partial.endsWith(next.slice(0, size))) return next.slice(size);
  }
  // The model restarted a few lines back: find where the start of the new text sits in the recent tail.
  const probe = next.slice(0, 80);
  if (probe.length >= 40) {
    const tail = partial.slice(-1500);
    const at = tail.lastIndexOf(probe);
    if (at !== -1) {
      const overlapped = tail.slice(at);
      if (next.startsWith(overlapped)) return next.slice(overlapped.length);
    }
  }
  return next;
}

/** Joins a cut off reply and its continuation with nothing added between them. */
export function stitch(partial: string, continuation: string): string {
  return partial + normalizeContinuation(partial, continuation);
}

/**
 * The continuation of a message the person asked to continue is saved as a new message, so it has to
 * stand on its own. When the earlier message stopped inside a code block, this one holds the WHOLE file:
 * the code written so far plus the rest, in one block with the same fence line (so the file keeps its name
 * and shows as one complete file card, not a second half with no beginning).
 */
export function shapeManualContinuation(previous: CutOff, reply: string): string {
  const body = normalizeContinuation(previous.partial, reply).replace(/^\n+/, "");
  if (!hasOpenFence(previous.partial)) return body;
  // The block is closed by the model's own closing fence. If it never wrote one, the caller either
  // closes it (a finished reply) or marks the reply as cut off (an unfinished one).
  const joined = previous.openCode + body;
  return `\`\`\`${previous.info || previous.language}\n${joined}`;
}

export interface Piece {
  /** The model's text exactly as returned, not trimmed, so a continuation joins without gluing words. */
  raw: string;
  cutOff: boolean;
}

/**
 * Finishes a reply that hit the length limit. `more` makes one continuation call (the caller knows the
 * provider) and returns null if it fails. Prose is simply ended at its last full sentence, as before.
 * Code is continued up to MAX_CONTINUATIONS times and stitched. If it is still unfinished, `truncated`
 * is true and the caller must say so to the person.
 */
export async function completeCutOff(
  first: Piece,
  more: (partial: string, timeoutMs: number) => Promise<Piece | null>,
  deadlineAt?: number
): Promise<{ text: string; truncated: boolean; continuations: number }> {
  if (!first.cutOff) return { text: first.raw.trim(), truncated: false, continuations: 0 };
  if (!isCodeReply(first.raw)) return { text: trimToSentence(first.raw.trim()), truncated: false, continuations: 0 };

  let acc = first.raw;
  let continuations = 0;
  while (continuations < MAX_CONTINUATIONS) {
    const left = deadlineAt === undefined ? CODE_DEADLINE_MS : deadlineAt - Date.now();
    if (left < MIN_TIME_FOR_CONTINUATION_MS) break;
    const next = await more(acc, Math.min(CODE_CALL_TIMEOUT_MS, left - 5000));
    continuations += 1;
    if (!next) break;
    const joined = stitch(acc, next.raw);
    const grew = joined.length > acc.length;
    acc = joined;
    if (!next.cutOff) return { text: acc.trim(), truncated: false, continuations };
    if (!grew) break;
  }
  return { text: acc.trim(), truncated: true, continuations };
}

// ---------------------------------------------------------------------------
// Keeping the connection alive while a long reply is written
// ---------------------------------------------------------------------------
/**
 * Vercel's Edge runtime wants the first byte of a response within 25 seconds, and a long code reply can
 * take longer than that. This sends a harmless space straight away and every few seconds after, then the
 * finished JSON. Leading spaces are valid JSON, so the browser reads it exactly as before.
 * It does not stream the reply to the person. Errors travel inside the JSON, with their original status.
 */
export function keepAliveResponse(work: Promise<Response>, onCancel?: () => void): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(" "));
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(" "));
        } catch {
          if (timer) clearInterval(timer);
        }
      }, 5000);
      // The person may have left by the time the answer is ready. Writing to a closed stream throws, and that must
      // never become an unhandled error, so every write goes through this.
      const write = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          // the stream is closed, nothing to deliver
        }
      };
      work
        .then(async (response) => {
          const raw = await response.text();
          let body: Record<string, unknown> = {};
          try {
            body = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            body = {};
          }
          if (!response.ok) body = { ...body, error: typeof body.error === "string" ? body.error : "failed", failedStatus: response.status };
          write(JSON.stringify(body));
        })
        .catch(() => {
          write(JSON.stringify({ error: "Something went wrong.", failedStatus: 500 }));
        })
        .finally(() => {
          if (timer) clearInterval(timer);
          try {
            controller.close();
          } catch {
            // already closed
          }
        });
    },
    cancel() {
      if (timer) clearInterval(timer);
      // The person left. Whatever is still running for them is told to stop instead of finishing for nobody.
      try {
        onCancel?.();
      } catch {
        // stopping is best effort
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
