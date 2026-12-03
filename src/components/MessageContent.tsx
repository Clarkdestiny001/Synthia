import { useState, type ReactNode } from "react";
import { copyToClipboard } from "../lib/share";
import { CheckIcon, CopyIcon } from "./icons";

/**
 * Shows a character's reply the way a good chat app does: paragraphs with
 * breathing room, lists, `inline code`, and code in its own block with the
 * language name and a Copy button. Plain React elements only, never raw HTML,
 * so nothing in a reply can inject markup.
 */

type Block =
  | { kind: "code"; language: string; code: string }
  | { kind: "text"; text: string };

/** Splits the reply into prose and fenced code blocks. An unfinished fence runs to the end. */
function splitBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const fence = /```([^\n`]*)\n?([\s\S]*?)(?:```|$)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text)) !== null) {
    if (match.index > last) blocks.push({ kind: "text", text: text.slice(last, match.index) });
    blocks.push({ kind: "code", language: match[1].trim(), code: match[2].replace(/\n$/, "") });
    last = match.index + match[0].length;
    if (match[0].length === 0) fence.lastIndex += 1;
  }
  if (last < text.length) blocks.push({ kind: "text", text: text.slice(last) });
  return blocks;
}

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
      <p key={`${keyPrefix}-p${nodes.length}`} className="whitespace-pre-line">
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
        className={`flex flex-col gap-1 pl-5 ${list.ordered ? "list-decimal" : "list-disc"}`}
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
        <p key={`${keyPrefix}-h${nodes.length}`} className="font-semibold">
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

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (await copyToClipboard(code)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-[#0f1b2e] text-[#e8edf7] shadow-[0_6px_18px_rgba(15,27,46,0.18)] dark:bg-[#0a101c] dark:ring-1 dark:ring-white/10 dark:shadow-none">
      <div className="flex items-center justify-between px-4 pt-2.5 text-[0.75rem] font-semibold text-[#9aa6bd]">
        <span>{language || "code"}</span>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={copied ? "Copied" : "Copy code"}
          className="flex items-center gap-1.5 rounded-full px-2 py-1 active:scale-95"
        >
          {copied ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 pb-4 pt-2 font-mono text-[0.8rem] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MessageContent({ text }: { text: string }) {
  const blocks = splitBlocks(text);
  return (
    <div className="flex min-w-0 flex-col gap-3 break-words">
      {blocks.map((block, index) =>
        block.kind === "code" ? (
          <CodeBlock key={index} language={block.language} code={block.code} />
        ) : (
          renderProse(block.text, `b${index}`)
        )
      )}
    </div>
  );
}
