import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { SendIcon, CloseIcon } from "./icons";

const SERVICE_PICTURE = "/synthia-service.webp";

/** Shows the picture, or a clean "S" badge if the picture file is missing, never a broken image icon. */
function ServicePicture({ className }: { className: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <span className={`${className} flex items-center justify-center bg-accent-strong text-[1.1rem] font-bold text-white`}>S</span>
    );
  }
  return <img src={SERVICE_PICTURE} alt="" className={className} draggable={false} onError={() => setBroken(true)} />;
}

interface ServiceCenterProps {
  /** Opens a chat with Synthia, with this text already in the message box. */
  onAsk: (draft: string) => void;
  /** Opens the report screen. */
  onReportAvatar: () => void;
}

/**
 * Synthia's floating service center. A round button that floats on every
 * page. Tapping it opens a small panel to report a problem, settle a dispute
 * or ask for help, then takes the person to a chat with Synthia.
 */
export function ServiceCenter({ onAsk, onReportAvatar }: ServiceCenterProps) {
  const { t } = useT();
  const starters = [
    { label: t("support.settle"), text: t("support.draftDispute") },
    { label: t("support.help"), text: t("support.draftHelp") },
  ];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  
  useEffect(() => {
    if (!open) return;
    
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);
  
  function go(text: string) {
    setOpen(false);
    setDraft("");
    onAsk(text);
  }
  
  return (
    <>
      {open && (
        <button
          type="button"
          aria-label={t("support.close")}
          className="fixed inset-0 z-20 cursor-default bg-black/10"
          onClick={() => setOpen(false)}
        />
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(7.25rem+env(safe-area-inset-bottom))] z-30 flex justify-end px-4">
        <div className="pointer-events-auto flex flex-col items-end gap-3">
          {open && (
            <div
              role="dialog"
              aria-label={t("support.dialog")}
              className="enter-rise flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-3 rounded-[1.5rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-4 shadow-[0_12px_40px_var(--shadow-color)]"
            >
              <div className="flex items-center gap-3">
                <ServicePicture className="h-11 w-11 shrink-0 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="text-body font-semibold text-text-primary">Synthia</p>
                  <p className="text-[0.75rem] text-text-tertiary">{t("support.tagline")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t("common.close")}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-text-tertiary active:scale-90"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onReportAvatar();
                  }}
                  className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-start text-body text-text-primary transition duration-fast ease-out active:scale-[0.98]"
                >
                  {t("profile.reportAvatar")}
                </button>
                {starters.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => go(starter.text)}
                    className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-start text-body text-text-primary transition duration-fast ease-out active:scale-[0.98]"
                  >
                    {starter.label}
                  </button>
                ))}
              </div>

              <div className="flex items-end gap-2 rounded-[1.4rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-1.5">
                <textarea
                  rows={1}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && draft.trim()) {
                      event.preventDefault();
                      go(draft.trim());
                    }
                  }}
                  placeholder={t("support.placeholder")}
                  className="max-h-24 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => draft.trim() && go(draft.trim())}
                  disabled={!draft.trim()}
                  aria-label={t("support.send")}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-strong text-white transition duration-fast ease-out active:scale-95 disabled:opacity-35"
                >
                  <SendIcon className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-label={t("support.dialog")}
            aria-expanded={open}
            className="h-14 w-14 overflow-hidden rounded-full bg-accent-strong shadow-[0_8px_24px_var(--shadow-color-strong)] ring-4 ring-[color-mix(in_srgb,var(--accent)_28%,transparent)] transition duration-fast ease-out active:scale-90"
          >
            <ServicePicture className="h-full w-full object-cover" />
          </button>
        </div>
      </div>
    </>
  );
}