import { useState } from "react";
import { saveCodeFile } from "../lib/codeFiles";
import { formatSize, typeLabel, type ChatFile } from "../lib/fileDelivery";
import { ChevronRightIcon, DownloadIcon } from "./icons";
import { FileViewer } from "./FileViewer";

/**
 * The files of one reply, as a compact list of cards. Tapping a card opens the viewer, the small button on
 * the right downloads that one file. Several files share one list, in the order the character wrote them.
 */
export function FileCards({ files }: { files: ChatFile[] }) {
  const [open, setOpen] = useState<number | null>(null);

  function download(file: ChatFile) {
    try {
      saveCodeFile(file.code, file.saveName);
    } catch {
      // The browser refused the download. Opening the file and using Copy still works.
    }
  }

  return (
    <div className="fc-list" role="list" aria-label={files.length === 1 ? "Attached file" : `${files.length} attached files`}>
      {files.length > 1 && <div className="fc-head">{files.length} files</div>}
      {files.map((file, index) => (
        <div className="fc-row" role="listitem" key={file.id}>
          <button type="button" className="fc-main" onClick={() => setOpen(index)} aria-label={`Open ${file.label}`}>
            <span className="fc-badge" aria-hidden="true">
              {(file.extension || "file").slice(0, 5)}
            </span>
            <span className="fc-text">
              <span className="fc-name" title={file.label}>
                {file.label}
              </span>
              <span className="fc-sub">
                {typeLabel(file.extension)} · {file.lines} {file.lines === 1 ? "line" : "lines"} · {formatSize(file.bytes)}
                {file.incomplete && <span className="fc-warn">Incomplete</span>}
              </span>
            </span>
            <ChevronRightIcon className="fc-chev" />
          </button>
          <button type="button" className="fc-dl" onClick={() => download(file)} aria-label={`Download ${file.saveName}`} title={`Download ${file.saveName}`}>
            <DownloadIcon />
          </button>
        </div>
      ))}
      {open !== null && <FileViewer files={files} startIndex={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
