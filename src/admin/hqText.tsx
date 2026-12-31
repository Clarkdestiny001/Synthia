
/**
 * Turns Synthia's plain text answers into readable blocks. She writes light markdown
 * (**bold**, *italic*, `code`, "- " bullets, "1." lists, "#" headings), and showing the raw
 * symbols makes long answers hard to read. Only these few patterns are handled. Nothing is
 * ever treated as HTML, so the text cannot inject markup.
 */

type Block =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullets"; items: string[] }
  | { kind: "numbers"; items: string[] };

const BULLET = /^\s*[-*\u2022]\s+(.*)$/;
const NUMBER = /^\s*\d{1,2}[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,4}\s+(.*)$/;
const BOLD_LINE = /^\s*\*\*([^*]+?)\*\*\s*:?\s*$/;

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { kind: "bullets" | "numbers"; items: string[] } | null = null;
  const flushPara = () => {
    if (para.length > 0) blocks.push({ kind: "paragraph", text: para.join(" ") });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    if (line.trim() === "") {
      flushPara();
      flushList();
      continue;
    }
    const heading = HEADING.exec(line) ?? BOLD_LINE.exec(line);
    if (heading) {
      flushPara();
      flushList();
      blocks.push({ kind: "heading", text: heading[1].trim() });
      continue;
    }
    const bullet = BULLET.exec(line);
    const number = bullet ? null : NUMBER.exec(line);
    if (bullet || number) {
      flushPara();
      const kind = bullet ? "bullets" : "numbers";
      if (list && list.kind !== kind) flushList();
      if (!list) list = { kind, items: [] };
      list.items.push((bullet ?? number)![1]);
      continue;
    }
    // A plain line right after a list item continues that item (wrapped text).
    if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  return blocks;
}

const INLINE = /(\*\*[^*]+?\*\*|`[^`]+?`|\*[^*\s][^*]*?\*)/g;

function inline(text: string, tone: "light" | "dark"): Array<string | JSX.Element> {
  const out: Array<string | JSX.Element> = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const token = match[0];
    if (token.startsWith("**")) {
      out.push(
        <strong key={key++} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`")) {
      out.push(
        <code key={key++} className={`rounded-md px-1.5 py-0.5 font-mono text-[0.82em] ${tone === "light" ? "bg-white/20" : "bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]"}`}>
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      out.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }
    last = at + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Tool style names such as check_report_status read better as a small code chip. */
function chips(text: string, tone: "light" | "dark"): Array<string | JSX.Element> {
  return inline(text, tone).flatMap((part, index) => {
    if (typeof part !== "string") return [part];
    return part.split(/\b([a-z]+(?:_[a-z]+)+)\b/g).map((piece, i) =>
      i % 2 === 1 ? (
        <code key={`${index}-${i}`} className={`rounded-md px-1.5 py-0.5 font-mono text-[0.82em] ${tone === "light" ? "bg-white/20" : "bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]"}`}>
          {piece}
        </code>
      ) : (
        piece
      ),
    );
  });
}

export function HqText({ text, tone = "dark" }: { text: string; tone?: "light" | "dark" }) {
  const blocks = parseBlocks(text);
  return (
    <div className="flex flex-col gap-2.5">
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          return (
            <p key={index} className={`${index > 0 ? "mt-1.5 " : ""}text-[0.78rem] font-semibold uppercase tracking-wider ${tone === "light" ? "text-white/80" : "text-accent"}`}>
              {chips(block.text, tone)}
            </p>
          );
        }
        if (block.kind === "paragraph") return <p key={index}>{chips(block.text, tone)}</p>;
        const Tag = block.kind === "bullets" ? "ul" : "ol";
        return (
          <Tag key={index} className={`flex flex-col gap-2 ps-5 ${block.kind === "bullets" ? "list-disc" : "list-decimal"} marker:text-text-tertiary`}>
            {block.items.map((item, i) => (
              <li key={i} className="ps-0.5">
                {chips(item, tone)}
              </li>
            ))}
          </Tag>
        );
      })}
    </div>
  );
}
