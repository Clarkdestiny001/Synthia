import { useEffect, useState } from "react";
import { getAttachmentUrl } from "../conversation/conversation.engine";
import type { Attachment } from "../conversation/conversation.model";
import { isImageMime } from "../chat/chat.logic";
import { FileIcon } from "./icons";

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface AttachmentViewProps {
  attachment: Attachment;
  /** Tapping a picture opens it larger. Without this it falls back to opening the picture in a new tab. */
  onOpenImage?: (url: string, name: string) => void;
}

/** One attachment: a picture you can tap to enlarge, or a file chip you can tap to open. */
export function AttachmentView({ attachment, onOpenImage }: AttachmentViewProps) {
  const [url, setUrl] = useState<string | null>(attachment.previewUrl ?? null);
  const [broken, setBroken] = useState(false);
  const isImage = isImageMime(attachment.mime);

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
    if (broken) {
      return (
        <div className="flex h-24 w-40 items-center justify-center rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3 text-center text-[0.75rem] text-text-tertiary">
          This picture couldn't load
        </div>
      );
    }
    if (!url) {
      return <div className="h-40 w-40 animate-pulse rounded-2xl bg-[var(--bg-elevated)]" aria-label="Loading picture" />;
    }
    const img = (
      <img
        src={url}
        alt={attachment.name}
        loading="lazy"
        onError={() => setBroken(true)}
        className="block max-h-64 w-auto max-w-full rounded-2xl object-cover"
      />
    );
    return onOpenImage ? (
      <button type="button" aria-label={`Open ${attachment.name}`} onClick={() => onOpenImage(url, attachment.name)} className="block max-w-full active:scale-[0.99]">
        {img}
      </button>
    ) : (
      <a href={url} target="_blank" rel="noreferrer" className="block max-w-full">
        {img}
      </a>
    );
  }

  const chip = (
    <>
      <FileIcon className="h-6 w-6 shrink-0 text-accent" />
      <span className="min-w-0">
        <span className="block truncate text-caption text-text-primary">{attachment.name}</span>
        <span className="block text-[0.7rem] text-text-tertiary">{formatSize(attachment.size)}</span>
      </span>
    </>
  );
  const className = "flex max-w-[16rem] items-center gap-2.5 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3 py-2.5";
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className={className}>
      {chip}
    </a>
  ) : (
    <div className={className}>{chip}</div>
  );
}
