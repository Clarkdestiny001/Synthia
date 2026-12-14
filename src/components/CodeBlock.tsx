import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { copyToClipboard } from "../lib/share";
import { useT } from "../i18n";
import { describeCodeBlock, pdfFileName, saveCodeFile, saveCodePdf } from "../lib/codeFiles";
import { CheckIcon, CopyIcon, DownloadIcon, FileIcon, ListNumbersIcon, MoreIcon } from "./icons";

/**
 * One code block with its own small toolbar: Copy and Save are always visible, and the less used actions
 * (Save as PDF, line numbers) sit in a small three dot menu. Every block keeps its own state, so several
 * blocks, or several files in one reply, work independently. The header is no taller than the old one.
 */
interface CodeBlockProps {
  /** Everything after the three backticks, for example "html" or "js app.js". */
  info: string;
  code: string;
  /** The last line of prose above the block. A file name on its own line there names the file. */
  hint: string;
}

export function CodeBlock({ info, code, hint }: CodeBlockProps) {
  const { t } = useT();
  const file = useMemo(() => describeCodeBlock(info, code, hint), [info, code, hint]);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<"file" | "pdf" | null>(null);
  const [numbers, setNumbers] = useState(false);
  const [menu, setMenu] = useState<{ top: number; right: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    },
    []
  );

  // The menu is drawn on the page itself, so the rounded code box never clips it and no scrolling parent moves it.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || moreRef.current?.contains(target)) return;
      close();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  function flash(setter: () => void, reset: () => void) {
    setter();
    timers.current.push(window.setTimeout(reset, 1600));
  }

  async function copy() {
    if (await copyToClipboard(code)) flash(() => setCopied(true), () => setCopied(false));
  }

  function saveFile() {
    try {
      saveCodeFile(code, file.saveName);
      flash(() => setSaved("file"), () => setSaved(null));
    } catch {
      // The browser refused the download. Nothing else to do, the Copy button still works.
    }
  }

  function savePdf() {
    setMenu(null);
    try {
      saveCodePdf(file.named ? file.label : file.saveName, code, pdfFileName(file.saveName), numbers);
      flash(() => setSaved("pdf"), () => setSaved(null));
    } catch {
      // Same as above.
    }
  }

  function toggleMenu() {
    if (menu) {
      setMenu(null);
      return;
    }
    const box = moreRef.current?.getBoundingClientRect();
    if (box) setMenu({ top: box.bottom + 4, right: Math.max(8, window.innerWidth - box.right) });
  }

  const name = file.label;
  const gutter = useMemo(() => (numbers ? code.split("\n").map((_, index) => index + 1).join("\n") : ""), [numbers, code]);

  return (
    <div className="chat-code overflow-hidden rounded-2xl">
      <div className="code-bar">
        <span className="code-bar-name" dir="ltr" title={name}>
          {name}
        </span>
        <div className="code-bar-actions">
          <button type="button" className="code-btn" onClick={() => void copy()} aria-label={copied ? t("common.copied") : t("file.copyNamed", { name })} title={t("file.copyCode")}>
            {copied ? <CheckIcon /> : <CopyIcon />}
            {copied && <span>{t("common.copied")}</span>}
          </button>
          <button type="button" className="code-btn" onClick={saveFile} aria-label={t("file.saveNamed", { name: file.saveName })} title={t("file.saveAs", { name: file.saveName })}>
            {saved === "file" ? <CheckIcon /> : <DownloadIcon />}
          </button>
          <button
            ref={moreRef}
            type="button"
            className="code-btn"
            onClick={toggleMenu}
            aria-label={t("file.moreCode")}
            aria-haspopup="menu"
            aria-expanded={menu ? true : false}
            title={t("file.more")}
          >
            {saved === "pdf" ? <CheckIcon /> : <MoreIcon />}
          </button>
        </div>
      </div>
      {numbers ? (
        <pre dir="ltr" className="chat-code-numbered overflow-x-auto pb-4 pt-2 font-mono text-[0.8rem] leading-relaxed">
          <span className="chat-code-gutter" aria-hidden="true">
            {gutter}
          </span>
          <code>{code}</code>
        </pre>
      ) : (
        <pre dir="ltr" className="overflow-x-auto px-4 pb-4 pt-2 font-mono text-[0.8rem] leading-relaxed">
          <code>{code}</code>
        </pre>
      )}
      {menu &&
        createPortal(
          <div ref={menuRef} className="code-menu" role="menu" style={{ top: menu.top, right: menu.right }}>
            <button type="button" role="menuitem" className="code-menu-item" onClick={savePdf}>
              <FileIcon />
              <span>{t("file.savePdf")}</span>
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={numbers}
              className="code-menu-item"
              onClick={() => {
                setNumbers((value) => !value);
                setMenu(null);
              }}
            >
              <ListNumbersIcon />
              <span>{t("file.lineNumbers")}</span>
              {numbers && <CheckIcon className="code-menu-check" />}
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
