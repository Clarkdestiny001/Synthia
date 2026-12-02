import { useEffect, useState } from "react";
import { CharacterPortrait } from "./CharacterPortrait";
import { SendIcon, ServiceIcon, CloseIcon } from "./icons";
import { SYNTHIA_ID } from "../characters/synthia";

interface ServiceCenterProps {
  /** Opens a chat with Synthia, with this text already in the message box. */
  onAsk: (draft: string) => void;
}

const STARTERS = [
  { label: "Report an avatar", text: "I want to report an avatar: " },
  { label: "Settle a dispute", text: "An avatar and I have a disagreement: " },
  { label: "I need help", text: "I need help with: " },
];

/**
 * Synthia's floating service center. A round button that floats on every
 * page. Tapping it opens a small panel to report a problem, settle a dispute
 * or ask for help, then takes the person to a chat with Synthia.
 */
export function ServiceCenter({ onAsk }: ServiceCenterProps) {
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
          aria-label="Close service center"
          className="fixed inset-0 z-20 cursor-default bg-black/10"
          onClick={() => setOpen(false)}
        />
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(7.25rem+env(safe-area-inset-bottom))] z-30 flex justify-end px-4">
        <div className="pointer-events-auto flex flex-col items-end gap-3">
          {open && (
            <div
              role="dialog"
              aria-label="Synthia service center"
              className="enter-rise flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-3 rounded-[1.5rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-4 shadow-[0_12px_40px_var(--shadow-color)]"
            >
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full">
                  <CharacterPortrait id={SYNTHIA_ID} name="Synthia" hue={215} motif="star" size="fill" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-body font-semibold text-text-primary">Synthia</p>
                  <p className="text-[0.75rem] text-text-tertiary">Service center. Every avatar answers to me.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-text-tertiary active:scale-90"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                {STARTERS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => go(starter.text)}
                    className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-2.5 text-left text-body text-text-primary transition duration-fast ease-out active:scale-[0.98]"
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
                  placeholder="What happened?"
                  className="max-h-24 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => draft.trim() && go(draft.trim())}
                  disabled={!draft.trim()}
                  aria-label="Send to Synthia"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white transition duration-fast ease-out active:scale-95 disabled:opacity-35"
                >
                  <SendIcon className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-label="Synthia service center"
            aria-expanded={open}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-strong text-white shadow-[0_8px_24px_rgba(22,35,58,0.3)] ring-4 ring-[color-mix(in_srgb,var(--sky-400)_28%,transparent)] transition duration-fast ease-out active:scale-90"
          >
            <ServiceIcon className="h-7 w-7" />
          </button>
        </div>
      </div>
    </>
  );
}