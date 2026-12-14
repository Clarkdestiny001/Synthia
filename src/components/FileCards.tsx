import { useState } from "react";
import { useT } from "../i18n";
import { saveCodeFile } from "../lib/codeFiles";
import { formatSize, typeLabel, type ChatFile } from "../lib/fileDelivery";
import { ChevronRightIcon, DownloadIcon } from "./icons";
import { FileViewer } from "./FileViewer";

/**
 * The files of one reply, as a compact list of cards. Tapping a card opens the viewer, the small button on
 * the right downloads that one file. Several files share one list, in the order the character wrote them.
 */
export function FileCards({ files }: { files: ChatFile[] }) {
  const { t, tn } = useT();
  const [open, setOpen] = useState<number | null>(null);

  function download(file: ChatFile) {
    try {
      saveCodeFile(file.code, file.saveName);
    } catch {
      // The browser refused the download. Opening the file and using Copy still works.
    }
  }

  return (
    <div className="fc-list" role="list" aria-label={files.length === 1 ? t("file.attachedOne") : tn("file.attached", files.length)}>
      {files.length > 1 && <div className="fc-head">{tn("file.count", files.length)}</div>}
      {files.map((file, index) => (
        <div className="fc-row" role="listitem" key={file.id}>
          <button type="button" className="fc-main" onClick={() => setOpen(index)} aria-label={t("file.open", { name: file.label })}>
            <span className="fc-badge" aria-hidden="true">
              {(file.extension || "file").slice(0, 5)}
            </span>
            <span className="fc-text">
              <span className="fc-name" title={file.label}>
                <bdi>{file.label}</bdi>
              </span>
              <span className="fc-sub">
                {typeLabel(file.extension)} · {tn("file.lines", file.lines)} · <bdi dir="ltr">{formatSize(file.bytes)}</bdi>
                {file.incomplete && <span className="fc-warn">{t("file.incomplete")}</span>}
              </span>
            </span>
            <ChevronRightIcon className="fc-chev" />
          </button>
          <button type="button" className="fc-dl" onClick={() => download(file)} aria-label={t("file.download", { name: file.saveName })} title={t("file.download", { name: file.saveName })}>
            <DownloadIcon />
          </button>
        </div>
      ))}
      {open !== null && <FileViewer files={files} startIndex={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
