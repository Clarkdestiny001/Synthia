import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { CameraIcon, CloseIcon, FileIcon, ImageIcon, PlusIcon, SendIcon } from "./icons";

export interface PendingAttachment {
  id: string;
  file: File;
  /** Local preview for pictures. */
  previewUrl?: string;
}

interface ChatComposerProps {
  placeholder: string;
  draft: string;
  onDraftChange: (value: string) => void;
  attachments: PendingAttachment[];
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onSend: () => void;
  /** Turns the whole composer off (not signed in, still loading). */
  disabled: boolean;
  /** True while a reply is being made. */
  busy: boolean;
  error: string | null;
}

/**
 * The message bar. It floats above the bottom edge as one rounded card:
 * a plus button (camera, photos, files), the text box, and send.
 */
export function ChatComposer({
  placeholder,
  draft,
  onDraftChange,
  attachments,
  onAddFiles,
  onRemoveAttachment,
  onSend,
  disabled,
  busy,
  error,
}: ChatComposerProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  // Close the menu on an outside tap or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // Grow the text box as people type, up to a limit.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft]);

  function handlePicked(event: ChangeEvent<HTMLInputElement>) {
    const picked: File[] = Array.from(event.target.files ?? []);
    event.target.value = "";
    setMenuOpen(false);
    if (picked.length > 0) onAddFiles(picked);
  }

  const canSend = !disabled && !busy && (draft.trim().length > 0 || attachments.length > 0);

  const menuItems = [
    { label: "Camera", Icon: CameraIcon, ref: cameraRef },
    { label: "Photos", Icon: ImageIcon, ref: photosRef },
    { label: "Files", Icon: FileIcon, ref: filesRef },
  ];

  return (
    <div className="shrink-0 px-3 pb-[max(0.75rem,calc(env(safe-area-inset-bottom)+0.25rem))] pt-1 sm:px-6">
      <div className="mx-auto max-w-xl">
        {error && <p className="mb-1.5 px-2 text-caption text-coral">{error}</p>}

        <div className="relative rounded-[1.75rem] border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] shadow-[0_10px_30px_var(--shadow-color-strong)] backdrop-blur-xl">
          {attachments.length > 0 && (
            <ul className="flex gap-2 overflow-x-auto px-3 pt-3">
              {attachments.map((item) => (
                <li key={item.id} className="relative shrink-0">
                  {item.previewUrl ? (
                    <img src={item.previewUrl} alt={item.file.name} className="h-14 w-14 rounded-xl object-cover" />
                  ) : (
                    <div className="flex h-14 w-36 items-center gap-2 rounded-xl bg-[var(--bg-elevated)] px-2.5">
                      <FileIcon className="h-5 w-5 shrink-0 text-text-tertiary" />
                      <span className="truncate text-[0.7rem] text-text-secondary">{item.file.name}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-text-primary text-[var(--bg-elevated)] shadow"
                  >
                    <CloseIcon className="h-2.5 w-2.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-end gap-1.5 p-1.5">
            <div ref={menuRef} className="relative shrink-0">
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute bottom-full left-0 mb-3 w-48 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] p-1.5 shadow-[0_12px_34px_var(--shadow-color-strong)] backdrop-blur-xl"
                >
                  {menuItems.map(({ label, Icon, ref }) => (
                    <button
                      key={label}
                      type="button"
                      role="menuitem"
                      onClick={() => ref.current?.click()}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-body text-text-primary transition duration-fast ease-out active:scale-[0.98] hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
                    >
                      <Icon className="h-5 w-5 text-accent" />
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                disabled={disabled}
                aria-label="Add a photo or file"
                aria-expanded={menuOpen}
                className={`flex h-10 w-10 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out active:scale-95 disabled:opacity-40 ${
                  menuOpen ? "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent" : ""
                }`}
              >
                <PlusIcon className={`h-5 w-5 transition-transform duration-fast ease-out ${menuOpen ? "rotate-45" : ""}`} />
              </button>
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePicked} />
              <input ref={photosRef} type="file" accept="image/*" multiple className="hidden" onChange={handlePicked} />
              <input ref={filesRef} type="file" multiple className="hidden" onChange={handlePicked} />
            </div>

            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (canSend) onSend();
                }
              }}
              disabled={disabled}
              placeholder={placeholder}
              className="max-h-28 min-w-0 flex-1 resize-none bg-transparent px-1 py-2.5 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none disabled:opacity-50"
            />

            <button
              type="button"
              onClick={onSend}
              disabled={!canSend}
              aria-label="Send"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-strong text-white transition duration-fast ease-out active:scale-95 disabled:opacity-35"
            >
              <SendIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
