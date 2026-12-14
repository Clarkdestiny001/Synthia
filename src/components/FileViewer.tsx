import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { closeOverlayEntry, dropOverlayEntry, openOverlayEntry } from "../navigation/appHistory";
import { copyToClipboard } from "../lib/share";
import { pdfFileName, saveCodeFile, saveCodePdf } from "../lib/codeFiles";
import { buildPreview, formatSize, previewKindOf, typeLabel, type ChatFile } from "../lib/fileDelivery";
import { highlight, tokensToLines, canHighlight } from "../lib/highlight";
import { BackIcon, CheckIcon, CopyIcon, DownloadIcon, FileIcon, ListNumbersIcon, MoreIcon, WrapIcon } from "./icons";
import { useT } from "../i18n";

/**
 * The file viewer: a full screen layer over the chat with Preview and Code modes. It is drawn on the page
 * itself, so the conversation underneath is never unmounted and the scroll position stays exactly where it was.
 * The phone's back action closes it (it has its own history entry), and so does the arrow or Escape.
 */
interface FileViewerProps {
  files: ChatFile[];
  startIndex: number;
  onClose: () => void;
}

type Mode = "code" | "preview";

export function FileViewer({ files, startIndex, onClose }: FileViewerProps) {
  const { t, tn } = useT();
  const [index, setIndex] = useState(Math.min(Math.max(startIndex, 0), files.length - 1));
  const [mode, setMode] = useState<Mode>("code");
  const [numbers, setNumbers] = useState(false);
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState<"file" | "pdf" | null>(null);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState("");
  const timers = useRef<number[]>([]);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const rootRef = useRef<HTMLDivElement | null>(null);

  const file = files[index];
  const previewKind = useMemo(() => previewKindOf(file, files), [file, files]);
  const preview = useMemo(() => (previewKind ? buildPreview(file, files) : null), [file, files, previewKind]);

  // The viewer owns one history entry while it is open.
  useEffect(() => {
    openOverlayEntry(() => closeRef.current());
    return () => dropOverlayEntry();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (menu) setMenu(false);
      else closeOverlayEntry();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menu]);

  useEffect(() => {
    rootRef.current?.focus();
    return () => timers.current.forEach((id) => window.clearTimeout(id));
  }, []);

  // Switching file starts on the code again, and clears the little confirmations.
  useEffect(() => {
    setMode("code");
    setCopied(false);
    setSaved(null);
    setError("");
  }, [index]);

  function flash(set: () => void, reset: () => void) {
    set();
    timers.current.push(window.setTimeout(reset, 1600));
  }

  async function copy() {
    if (await copyToClipboard(file.code)) flash(() => setCopied(true), () => setCopied(false));
    else setError(t("file.viewer.copyFailed"));
  }

  function save() {
    try {
      saveCodeFile(file.code, file.saveName);
      flash(() => setSaved("file"), () => setSaved(null));
    } catch {
      setError(t("file.viewer.saveFailed"));
    }
  }

  function savePdf() {
    setMenu(false);
    try {
      saveCodePdf(file.label, file.code, pdfFileName(file.saveName), numbers);
      flash(() => setSaved("pdf"), () => setSaved(null));
    } catch {
      setError(t("file.viewer.saveFailed"));
    }
  }

  const showPreview = mode === "preview" && preview;

  return createPortal(
    <div ref={rootRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={file.label} className="fv-root">
      <header className="fv-head">
        <button type="button" className="fv-icon" onClick={() => closeOverlayEntry()} aria-label={t("file.viewer.back")}>
          <BackIcon />
        </button>
        <div className="fv-title">
          <span className="fv-name" title={file.label}>
            <bdi>{file.label}</bdi>
          </span>
          <span className="fv-sub">
            {typeLabel(file.extension)} · {tn("file.lines", file.lines)} · <bdi dir="ltr">{formatSize(file.bytes)}</bdi>
          </span>
        </div>
        <div className="fv-actions">
          <button type="button" className="fv-icon" onClick={() => void copy()} aria-label={t("file.copyNamed", { name: file.label })} title={t("file.viewer.copyThis")}>
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
          <button type="button" className="fv-icon" onClick={save} aria-label={t("file.saveNamed", { name: file.saveName })} title={t("file.saveAs", { name: file.saveName })}>
            {saved === "file" ? <CheckIcon /> : <DownloadIcon />}
          </button>
          <button
            type="button"
            className="fv-icon"
            onClick={() => setMenu((value) => !value)}
            aria-label={t("file.viewer.moreFile")}
            aria-haspopup="menu"
            aria-expanded={menu}
            title={t("file.more")}
          >
            {saved === "pdf" ? <CheckIcon /> : <MoreIcon />}
          </button>
        </div>
        {menu && (
          <>
            <div className="fv-scrim" onPointerDown={() => setMenu(false)} />
            <div className="fv-menu" role="menu">
              <button type="button" role="menuitem" className="fv-menu-item" onClick={savePdf}>
                <FileIcon />
                <span>{t("file.savePdf")}</span>
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={numbers}
                className="fv-menu-item"
                onClick={() => {
                  setNumbers((value) => !value);
                  setMenu(false);
                }}
              >
                <ListNumbersIcon />
                <span>{t("file.lineNumbers")}</span>
                {numbers && <CheckIcon className="fv-menu-check" />}
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={wrap}
                className="fv-menu-item"
                onClick={() => {
                  setWrap((value) => !value);
                  setMenu(false);
                }}
              >
                <WrapIcon />
                <span>{t("file.wrapLines")}</span>
                {wrap && <CheckIcon className="fv-menu-check" />}
              </button>
            </div>
          </>
        )}
      </header>

      {(files.length > 1 || preview) && (
        <div className="fv-bar">
          {preview && (
            <div className="fv-seg" role="tablist" aria-label={t("file.viewer.mode")}>
              <button type="button" role="tab" aria-selected={mode === "preview"} className={mode === "preview" ? "is-on" : ""} onClick={() => setMode("preview")}>
                {t("file.viewer.preview")}
              </button>
              <button type="button" role="tab" aria-selected={mode === "code"} className={mode === "code" ? "is-on" : ""} onClick={() => setMode("code")}>
                {t("file.viewer.code")}
              </button>
            </div>
          )}
          {files.length > 1 && (
            <div className="fv-files" role="tablist" aria-label={t("file.viewer.filesInReply")}>
              {files.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={i === index}
                  className={i === index ? "fv-chip is-on" : "fv-chip"}
                  onClick={() => setIndex(i)}
                  title={item.label}
                >
                  <bdi>{item.label.slice(item.label.lastIndexOf("/") + 1)}</bdi>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="fv-note" role="alert">
          {error}
        </p>
      )}
      {file.incomplete && <p className="fv-note">{t("file.viewer.cutOff")}</p>}
      {showPreview && preview.missing.length > 0 && (
        <p className="fv-note">
          {t("file.viewer.missing", { files: preview.missing.join(", ") })}
        </p>
      )}

      {showPreview ? (
        <iframe
          key={`${file.id}-preview`}
          title={t("file.viewer.previewOf", { name: file.label })}
          className="fv-frame"
          sandbox="allow-scripts allow-forms allow-modals allow-popups"
          srcDoc={preview.html}
        />
      ) : (
        <CodeView key={file.id} file={file} numbers={numbers} wrap={wrap} />
      )}
    </div>,
    document.body
  );
}

function CodeView({ file, numbers, wrap }: { file: ChatFile; numbers: boolean; wrap: boolean }) {
  const { t } = useT();
  const lines = useMemo(() => tokensToLines(highlight(file.code, file.extension || file.language)), [file]);
  const colored = useMemo(() => canHighlight(file.code), [file.code]);
  return (
    <div dir="ltr" className="fv-code chat-code" data-colored={colored ? "yes" : "no"} data-wrap={wrap ? "yes" : "no"}>
      <div className="fv-lines" role="document" aria-label={t("file.viewer.sourceOf", { name: file.label })}>
        {lines.map((line, i) => (
          <div className="fv-line" key={i}>
            {numbers && (
              <span className="fv-num" aria-hidden="true">
                {i + 1}
              </span>
            )}
            <span className="fv-text">
              {line.length === 0
                ? "​"
                : line.map((token, t) =>
                    token.kind ? (
                      <span key={t} className={`hl-${token.kind}`}>
                        {token.text}
                      </span>
                    ) : (
                      token.text
                    )
                  )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
