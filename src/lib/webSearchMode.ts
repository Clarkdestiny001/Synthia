/**
 * Client side of web search. The server decides who may search and whether a search runs; this file only keeps the
 * person's choice and reads the sources block the server writes under a searched reply.
 */

export type WebSearchMode = "auto" | "on" | "off";

const KEY = "synthia-web-search";

/** Auto is the default: Synthia searches only when a message clearly needs current information. */
export function readWebSearchMode(): WebSearchMode {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw === "on" || raw === "off" || raw === "auto" ? raw : "auto";
  } catch {
    return "auto";
  }
}

export function writeWebSearchMode(mode: WebSearchMode): void {
  try {
    window.localStorage.setItem(KEY, mode);
  } catch {
    // Not remembered is fine, the choice still applies until the page is closed.
  }
}

/** The menu row cycles: Auto, On, Off, then Auto again. */
export function nextWebSearchMode(mode: WebSearchMode): WebSearchMode {
  return mode === "auto" ? "on" : mode === "on" ? "off" : "auto";
}

export interface ReplySource {
  title: string;
  url: string;
}

// Must match SOURCES_HEADER in api/_lib/websearch.ts. Only a block at the very end, in exactly this shape, becomes
// links. Anything else in a reply stays plain text.
const BLOCK = /\n{1,}Sources from web search:\n((?:- \[[^\]\n]{1,120}\]\(https:\/\/[^\s)]{1,500}\)[ \t]*(?:\n|$))+)\s*$/;
const LINE = /^- \[([^\]\n]{1,120})\]\((https:\/\/[^\s)]{1,500})\)/;

function safeHttps(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Splits a reply into its text and the real sources the server added. No block means no links. */
export function splitSources(text: string): { body: string; sources: ReplySource[] } {
  const match = BLOCK.exec(text);
  if (!match) return { body: text, sources: [] };
  const sources: ReplySource[] = [];
  for (const line of match[1].split("\n")) {
    const parsed = LINE.exec(line.trim());
    const url = parsed ? safeHttps(parsed[2]) : null;
    if (parsed && url && !sources.some((s) => s.url === url)) sources.push({ title: parsed[1], url });
  }
  if (sources.length === 0) return { body: text, sources: [] };
  return { body: text.slice(0, match.index), sources };
}
