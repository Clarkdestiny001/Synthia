import { useEffect, useState } from "react";
import { getAttachmentUrl } from "../conversation/conversation.engine";
import type { Attachment } from "../conversation/conversation.model";
import { FileIcon } from "./icons";

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** One sent attachment: a picture thumbnail, or a file chip you can tap to open. */
export function AttachmentView({ attachment }: { attachment: Attachment }) {
  const [url, setUrl] = useState<string | null>(attachment.previewUrl ?? null);
  const isImage = attachment.mime.startsWith("image/");

  useEffect(() => {
    if (attachment.previewUrl) return;
    let cancelled = false;
    getAttachmentUrl(attachment.path)
      .then((signed) => {
        if (!cancelled) setUrl(signed);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [attachment.path, attachment.previewUrl]);

  if (isImage) {
    return url ? (
      <a href={url} target="_blank" rel="noreferrer">
        <img src={url} alt={attachment.name} className="max-h-60 max-w-full rounded-2xl object-cover" />
      </a>
    ) : (
      <div className="h-40 w-40 animate-pulse rounded-2xl bg-[var(--bg-elevated)]" aria-label="Loading picture" />
    );
  }

  const chip = (
    <>
      <FileIcon className="h-6 w-6 shrink-0 text-accent-strong" />
      <span className="min-w-0">
        <span className="block truncate text-caption text-text-primary">{attachment.name}</span>
        <span className="block text-[0.7rem] text-text-tertiary">{formatSize(attachment.size)}</span>
      </span>
    </>
  );
  const className = "flex max-w-[16rem] items-center gap-2.5 rounded-2xl bg-[var(--bg-elevated)] px-3 py-2.5";
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className={className}>
      {chip}
    </a>
  ) : (
    <div className={className}>{chip}</div>
  );
}
