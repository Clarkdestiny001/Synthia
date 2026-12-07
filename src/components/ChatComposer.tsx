import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { CameraIcon, CloseIcon, FileIcon, ImageIcon, PlusIcon, SendIcon } from "./icons";
import { MAX_IMAGE_PROMPT } from "../chat/chat.logic";

export interface PendingAttachment {
  id: string;
  file: File;
  /** Local preview for pictures. */
  previewUrl ? : string;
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
  /** True while a reply or a picture is being made. */
  busy: boolean;
  error: string | null;
  /** True only when the server really has an image model. Otherwise the Generate image pill is not shown. */
  imageAvailable ? : boolean;
  /** In image mode the box describes a picture and Send makes it. */
  imageMode ? : boolean;
  onToggleImageMode ? : () => void;
  onGenerate ? : () => void;
  /** The iPhone keyboard is up, so the home bar space below is not needed. */
  keyboardOpen ? : boolean;
}

/**
 * The message bar: a plus menu (camera, photos, files), a quick photo button, the text box and send.
 * Above it sits an optional Generate image pill.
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
  imageAvailable = false,
  imageMode = false,
  onToggleImageMode,
  onGenerate,
  keyboardOpen = false,
}: ChatComposerProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef < HTMLDivElement > (null);
  const textareaRef = useRef < HTMLTextAreaElement > (null);
  const cameraRef = useRef < HTMLInputElement > (null);
  const photosRef = useRef < HTMLInputElement > (null);
  const quickPhotosRef = useRef < HTMLInputElement > (null);
  const filesRef = useRef < HTMLInputElement > (null);
  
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
  
  function handlePicked(event: ChangeEvent < HTMLInputElement > ) {
    const picked: File[] = Array.from(event.target.files ?? []);
    event.target.value = "";
    setMenuOpen(false);
    if (picked.length > 0) onAddFiles(picked);
  }
  
  const showPill = imageAvailable && Boolean(onToggleImageMode);
  const canSend = !disabled && !busy && (imageMode ? draft.trim().length > 0 : draft.trim().length > 0 || attachments.length > 0);
  const submit = () => (imageMode && onGenerate ? onGenerate() : onSend());
  const attachOff = disabled || imageMode;
  
  const menuItems = [
    { label: "Camera", Icon: CameraIcon, ref: cameraRef },
    { label: "Photos", Icon: ImageIcon, ref: photosRef },
    { label: "Files", Icon: FileIcon, ref: filesRef },
  ];
  
  return (
    <div
      className={`shrink-0 px-3 pt-1 sm:px-6 ${
        keyboardOpen ? "pb-2" : "pb-[max(0.75rem,calc(env(safe-area-inset-bottom)+0.25rem))]"
      }`}
    >
      <div className="mx-auto max-w-xl">
        {error && (
          <p role="alert" className="mb-1.5 px-2 text-caption text-coral">
            {error}
          </p>
        )}

        {showPill && (
          <div className="mb-2 flex px-1">
            <button
              type="button"
              onClick={onToggleImageMode}
              disabled={disabled || busy}
              aria-pressed={imageMode}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[0.8rem] font-semibold transition duration-fast ease-out active:scale-95 disabled:opacity-40 ${
                imageMode
                  ? "border-transparent bg-accent-strong text-white"
                  : "border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] text-text-secondary"
              }`}
            >
              <WandIcon className="h-4 w-4" />
              {imageMode ? "Generating an image" : "Generate image"}
              {imageMode && <CloseIcon className="h-3 w-3" />}
            </button>
          </div>
        )}

        <div className="relative rounded-[1.75rem] border border-[var(--glass-1-border)] bg-[var(--glass-1-bg-fallback)] shadow-[0_10px_30px_var(--shadow-color-strong)] backdrop-blur-xl">
          {attachments.length > 0 && !imageMode && (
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

          <div className="flex items-end gap-0.5 p-1.5">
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
                disabled={attachOff}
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

            <button
              type="button"
              onClick={() => quickPhotosRef.current?.click()}
              disabled={attachOff}
              aria-label="Choose a picture"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out active:scale-95 disabled:opacity-40"
            >
              <ImageIcon className="h-5 w-5" />
            </button>
            <input ref={quickPhotosRef} type="file" accept="image/*" multiple className="hidden" onChange={handlePicked} />

            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              maxLength={imageMode ? MAX_IMAGE_PROMPT : undefined}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (canSend) submit();
                }
              }}
              disabled={disabled}
              placeholder={imageMode ? "Describe the picture you want..." : placeholder}
              className="max-h-28 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none disabled:opacity-50"
            />

            <button
              type="button"
              onClick={submit}
              disabled={!canSend}
              aria-label={imageMode ? "Generate" : "Send"}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-strong text-white transition duration-fast ease-out active:scale-95 disabled:opacity-35"
            >
              {busy ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
              ) : imageMode ? (
                <WandIcon className="h-4 w-4" />
              ) : (
                <SendIcon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A magic wand, local to the composer so the shared icon file stays untouched. */
function WandIcon({ className }: { className ? : string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M15 4V2M15 10V8M11 6H9M21 6h-2M18.5 2.5l-1 1M18.5 9.5l-1-1M12.5 2.5l1 1" />
      <path d="M4 20 14 10l-2-2L2 18z" transform="translate(1 1)" />
    </svg>
  );
}