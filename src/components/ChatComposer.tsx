import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { CameraIcon, CloseIcon, FileIcon, ImageIcon, PlusIcon, SearchIcon, SendIcon } from "./icons";
import { useDismiss } from "../lib/useDismiss";
import { useT } from "../i18n";
import { nextWebSearchMode, type WebSearchMode } from "../lib/webSearchMode";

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
  /** True while a reply or a picture is being made. */
  busy: boolean;
  error: string | null;
  /** The iPhone keyboard is up, so the home bar space below is not needed. */
  keyboardOpen?: boolean;
  /** Web search choice. The row is shown only when the person may use it; the server checks again on every message. */
  webSearch?: { mode: WebSearchMode; onChange: (mode: WebSearchMode) => void };
}

/**
 * The message bar: one plus menu (camera, photos, files) as the only attachment entry point, the text
 * box and send. Pictures are requested in plain conversation, so there is no generate button here.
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
  keyboardOpen = false,
  webSearch,
}: ChatComposerProps) {
  const { t } = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);

  // Close the menu on an outside tap or Escape. The ref holds the trigger and the menu together.
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuOpen, menuRef, closeMenu);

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
  // Only the Send button sends. Enter and Shift+Enter are left alone so the text box inserts a new line.
  // An empty or whitespace-only message (with no attachment) can never be sent.
  const submit = () => {
    if (canSend) onSend();
  };
  const attachOff = disabled;
  const searchLabel = webSearch
    ? webSearch.mode === "on"
      ? t("chat.composer.webSearchOn")
      : webSearch.mode === "off"
        ? t("chat.composer.webSearchOff")
        : t("chat.composer.webSearchAuto")
    : "";

  const menuItems = [
    { id: "camera", label: t("chat.composer.camera"), Icon: CameraIcon, ref: cameraRef },
    { id: "photos", label: t("chat.composer.photos"), Icon: ImageIcon, ref: photosRef },
    { id: "files", label: t("chat.composer.files"), Icon: FileIcon, ref: filesRef },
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
                    aria-label={t("chat.composer.remove", { name: item.file.name })}
                    className="absolute -end-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-text-primary text-[var(--bg-elevated)] shadow"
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
                  className="absolute bottom-full start-0 mb-3 w-56 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-1.5 shadow-[0_12px_34px_var(--shadow-color-strong)] backdrop-blur-xl"
                >
                  {menuItems.map(({ id, label, Icon, ref }) => (
                    <button
                      key={id}
                      type="button"
                      role="menuitem"
                      onClick={() => ref.current?.click()}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-body text-text-primary transition duration-fast ease-out active:scale-[0.98] hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
                    >
                      <Icon className="h-5 w-5 text-accent" />
                      {label}
                    </button>
                  ))}
                  {webSearch && (
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={webSearch.mode === "on"}
                      aria-label={t("chat.composer.webSearchAria", { state: searchLabel })}
                      onClick={() => webSearch.onChange(nextWebSearchMode(webSearch.mode))}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-body text-text-primary transition duration-fast ease-out active:scale-[0.98] hover:bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]"
                    >
                      <SearchIcon className="h-5 w-5 text-accent" />
                      <span className="min-w-0 flex-1 truncate">{t("chat.composer.webSearch")}</span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${
                          webSearch.mode === "on"
                            ? "bg-accent-strong text-white"
                            : "bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-text-secondary"
                        }`}
                      >
                        {searchLabel}
                      </span>
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                disabled={attachOff}
                aria-label={t("chat.composer.add")}
                aria-expanded={menuOpen}
                className={`relative flex h-10 w-10 items-center justify-center rounded-full text-text-secondary transition duration-fast ease-out active:scale-95 disabled:opacity-40 ${
                  menuOpen ? "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent" : ""
                }`}
              >
                <PlusIcon className={`h-5 w-5 transition-transform duration-fast ease-out ${menuOpen ? "rotate-45" : ""}`} />
                {webSearch?.mode === "on" && (
                  <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-accent-strong" data-testid="web-search-dot" aria-hidden="true" />
                )}
              </button>
              <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePicked} />
              <input ref={photosRef} type="file" accept="image/*" multiple className="hidden" onChange={handlePicked} />
              <input ref={filesRef} type="file" multiple className="hidden" onChange={handlePicked} />
            </div>

            <textarea
              ref={textareaRef}
              dir="auto"
              rows={1}
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              disabled={disabled}
              placeholder={placeholder}
              className="max-h-28 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-[1rem] leading-snug text-text-primary placeholder:text-text-tertiary focus:outline-none disabled:opacity-50"
            />

            <button
              type="button"
              onClick={submit}
              disabled={!canSend}
              aria-label={t("common.send")}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-strong text-white transition duration-fast ease-out active:scale-95 disabled:opacity-35"
            >
              {busy ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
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
