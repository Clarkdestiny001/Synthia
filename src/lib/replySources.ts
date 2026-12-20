/**
 * Reads the sources block the server writes under a reply that used a live lookup. Nothing here decides whether a
 * lookup happens: that is automatic and made on the server.
 */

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
