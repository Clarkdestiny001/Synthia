import { useEffect } from "react";
import { CloseIcon } from "./icons";
import { useT } from "../i18n";

interface ImageViewerProps {
  url: string;
  name: string;
  onClose: () => void;
}

/** Full screen view of a picture from the chat. Tap the dark area, the X, or press Escape to close. */
export function ImageViewer({ url, name, onClose }: ImageViewerProps) {
  const { t } = useT();
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={name}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(5,6,30,0.92)] p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      onClick={onClose}
    >
      <button
        type="button"
        aria-label={t("chat.viewer.close")}
        onClick={onClose}
        className="absolute end-3 top-[max(0.75rem,env(safe-area-inset-top))] flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white active:scale-95"
      >
        <CloseIcon className="h-5 w-5" />
      </button>
      <img
        src={url}
        alt={name}
        onClick={(event) => event.stopPropagation()}
        className="max-h-full max-w-full rounded-2xl object-contain"
      />
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => event.stopPropagation()}
        className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] rounded-full bg-white/15 px-4 py-2 text-caption font-semibold text-white active:scale-95"
      >
        {t("chat.viewer.openOriginal")}
      </a>
    </div>
  );
}
