import { useMemo, type ReactNode } from "react";
import { useT } from "../i18n";
import { splitSources } from "../lib/replySources";
import { planReply } from "../lib/fileDelivery";
import { CodeBlock } from "./CodeBlock";
import { FileCards } from "./FileCards";

/**
 * Shows a character's reply the way a good chat app does: paragraphs with
 * breathing room, lists, `inline code`, and code in its own block with a small
 * toolbar (see CodeBlock), and whole files as attachment cards (see FileCards and fileDelivery). Plain React elements only, never raw HTML,
 * so nothing in a reply can inject markup.
 */

function renderInline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={index} className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[0.88em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return part;
  });
}

const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const BULLET = /^\s*[-*•]\s+(.*)$/;
const HEADING = /^\s*#{1,4}\s+(.*)$/;

/** Turns a stretch of prose into paragraphs, numbered lists and bullet lists. */
function renderProse(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    nodes.push(
      <p key={`${keyPrefix}-p${nodes.length}`} dir="auto" className="whitespace-pre-line">
        {renderInline(paragraph.join("\n"))}
      </p>
    );
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    nodes.push(
      <Tag
        key={`${keyPrefix}-l${nodes.length}`}
        dir="auto"
        className={`flex flex-col gap-1 ps-5 ${list.ordered ? "list-decimal" : "list-disc"}`}
      >
        {list.items.map((item, index) => (
          <li key={index}>{renderInline(item)}</li>
        ))}
      </Tag>
    );
    list = null;
  };

  for (const line of lines) {
    const ordered = ORDERED.exec(line);
    const bullet = ordered ? null : BULLET.exec(line);
    const heading = ordered || bullet ? null : HEADING.exec(line);
    if (ordered || bullet) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (list && list.ordered !== isOrdered) flushList();
      if (!list) list = { ordered: isOrdered, items: [] };
      list.items.push((ordered ?? bullet)![1]);
    } else if (heading) {
      flushParagraph();
      flushList();
      nodes.push(
        <p key={`${keyPrefix}-h${nodes.length}`} dir="auto" className="font-semibold">
          {renderInline(heading[1])}
        </p>
      );
    } else if (line.trim() === "") {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return nodes;
}

export function MessageContent({ text }: { text: string }) {
  const { t } = useT();
  // Links appear only for the sources block the server writes after a real search. See splitSources.
  const { body, sources } = useMemo(() => splitSources(text), [text]);
  const segments = useMemo(() => planReply(body), [body]);
  return (
    <div className="flex min-w-0 flex-col gap-3 break-words">
      {segments.map((segment, index) => {
        if (segment.kind === "text") return renderProse(segment.text, `b${index}`);
        if (segment.kind === "files") return <FileCards key={`files${index}`} files={segment.files} />;
        return <CodeBlock key={`s${index}`} info={segment.info} code={segment.code} hint={segment.hint} />;
      })}
      {sources.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-[var(--glass-1-border)] pt-2" data-testid="web-sources">
          <p className="text-caption font-semibold text-text-tertiary">{t("chat.sources")}</p>
          <ul className="flex flex-col gap-1">
            {sources.map((source) => (
              <li key={source.url} dir="auto" className="min-w-0">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="break-words text-[0.85rem] text-accent underline underline-offset-2"
                >
                  {source.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
