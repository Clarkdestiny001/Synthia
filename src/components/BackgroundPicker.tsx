import { useEffect, useRef, useState, type ReactNode, type SVGProps } from "react";
import { useT } from "../i18n";
import {
  BUILTIN_BACKGROUNDS,
  backgroundLabel,
  MAX_UPLOADS,
  addUpload,
  appBackgroundNow,
  effectiveChatBackground,
  getAppChoice,
  getChatChoice,
  getUploads,
  removeUpload,
  resolveBackground,
  setAppChoice,
  setChatChoice,
  setPreview,
  useBackgroundVersion,
} from "../lib/backgrounds";
import { CheckIcon, CloseIcon } from "./icons";

/* ---------------------------------------------------------------------------
 * Background pictures: the layer behind a screen, the picker grid used on the
 * Appearance page, and the sheet opened from inside a chat.
 * ------------------------------------------------------------------------- */

export function PictureIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l4.6-4.4a1.6 1.6 0 0 1 2.2 0L15 16.6l1.6-1.6a1.6 1.6 0 0 1 2.2 0L20.5 16.7" />
    </svg>
  );
}

/**
 * Paints a picture behind the screen it sits in. The screen's root must have
 * the `isolate` class so the picture stays behind the content. While a picture
 * is showing, the plain screen colour is made see through.
 */
export function BackgroundLayer({ src }: { src: string | null }) {
  if (!src) return null;
  return (
    <>
      <style>{".atmosphere{background:transparent !important}"}</style>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url("${src}")` }} />
        <div className="absolute inset-0 bg-[color-mix(in_srgb,var(--bg-base)_62%,transparent)]" />
      </div>
    </>
  );
}

/** The app wide background. Used by screens that are not a chat. */
export function AppBackground() {
  useBackgroundVersion();
  return <BackgroundLayer src={appBackgroundNow()} />;
}

/** The background for one chat: its own pick, or the app background. */
export function ChatBackground({ characterId }: { characterId: string }) {
  useBackgroundVersion();
  return <BackgroundLayer src={effectiveChatBackground(characterId)} />;
}

interface TileProps {
  label: string;
  selected: boolean;
  onClick: () => void;
  image?: string | null;
  onRemove?: () => void;
  children?: ReactNode;
}

function Tile({ label, selected, onClick, image, onRemove, children }: TileProps) {
  const { t } = useT();
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        aria-label={label}
        className={`relative block aspect-[9/14] w-full overflow-hidden rounded-2xl border-2 bg-[var(--bg-elevated)] transition duration-fast ease-out active:scale-[0.97] ${
          selected ? "border-accent" : "border-[var(--glass-1-border)]"
        }`}
      >
        {image ? (
          <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" draggable={false} />
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-center text-[0.7rem] font-medium text-text-secondary">
            {children}
          </span>
        )}
        {selected && (
          <span className="absolute end-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent-strong text-white">
            <CheckIcon className="h-3 w-3" />
          </span>
        )}
        {image && (
          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-1.5 pb-1 pt-4 text-start text-[0.65rem] font-medium text-white">
            {label}
          </span>
        )}
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("appearance.bg.removeItem", { label })}
          className="absolute start-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white active:scale-90"
        >
          <CloseIcon className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

interface GridProps {
  value: string;
  onChange: (choice: string) => void;
  /** Chats get an extra first tile that follows the app background. */
  allowDefault?: boolean;
}

/** The picker: none, your own photos, an upload button, then the built in pictures. */
export function BackgroundGrid({ value, onChange, allowDefault }: GridProps) {
  const { t } = useT();
  useBackgroundVersion();
  const uploads = getUploads();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const result = await addUpload(file);
    setBusy(false);
    if ("error" in result) setError(result.error);
    else onChange(result.choice);
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2.5">
        {allowDefault && (
          <Tile label={t("appearance.bg.sameAsApp")} selected={value === "default"} onClick={() => onChange("default")}>
            <PictureIcon className="h-5 w-5" />
            {t("appearance.bg.sameAsApp")}
          </Tile>
        )}
        <Tile label={t("appearance.bg.none")} selected={value === "none"} onClick={() => onChange("none")}>
          <CloseIcon className="h-5 w-5" />
          {t("appearance.bg.none")}
        </Tile>

        {uploads.map((item, index) => (
          <Tile
            key={item.id}
            label={t("appearance.bg.yourPhotoN", { number: index + 1 })}
            image={item.dataUrl}
            selected={value === `upload:${item.id}`}
            onClick={() => onChange(`upload:${item.id}`)}
            onRemove={() => {
              removeUpload(item.id);
              if (value === `upload:${item.id}`) onChange(allowDefault ? "default" : "none");
            }}
          />
        ))}

        {uploads.length < MAX_UPLOADS && (
          <Tile label={t("appearance.bg.addPhoto")} selected={false} onClick={() => fileInput.current?.click()}>
            <span className="text-[1.5rem] leading-none text-accent">+</span>
            {busy ? t("appearance.bg.adding") : t("appearance.bg.yourPhoto")}
          </Tile>
        )}

        {BUILTIN_BACKGROUNDS.map((item) => (
          <Tile
            key={item.id}
            label={backgroundLabel(item)}
            image={resolveBackground(item.id)}
            selected={value === item.id}
            onClick={() => onChange(item.id)}
          />
        ))}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      {error && <p className="px-1 text-caption text-coral">{error}</p>}
    </div>
  );
}

/** A small bar that pops up near the top the moment a new picture is picked. */
function SavePopup({ onSave, onCancel }: { onSave: () => void; onCancel: () => void }) {
  const { t } = useT();
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-50 flex justify-center px-4">
      <div
        role="status"
        className="enter-rise pointer-events-auto flex items-center gap-2 rounded-full border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] py-1.5 ps-4 pe-1.5 shadow-[0_8px_30px_var(--shadow-color)]"
      >
        <span className="text-caption font-medium text-text-secondary">{t("appearance.bg.previewing")}</span>
        <button type="button" onClick={onCancel} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary active:scale-95">
          {t("common.cancel")}
        </button>
        <button type="button" onClick={onSave} className="rounded-full bg-accent-strong px-4 py-1.5 text-caption font-semibold text-white active:scale-95">
          {t("common.save")}
        </button>
      </div>
    </div>
  );
}

/** The Appearance page section for the app wide background. A pick previews at once and is kept only after Save. */
export function AppBackgroundSetting() {
  useBackgroundVersion();
  const saved = getAppChoice();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved;
  const changed = value !== saved;

  // Leaving the page without saving drops the preview.
  useEffect(() => () => setPreview("app", null), []);

  function pick(choice: string) {
    setDraft(choice);
    setPreview("app", choice === saved ? null : choice);
  }

  function save() {
    setPreview("app", null);
    setAppChoice(value);
    setDraft(null);
  }

  function cancel() {
    setPreview("app", null);
    setDraft(null);
  }

  return (
    <div className="flex flex-col gap-3">
      <BackgroundGrid value={value} onChange={pick} />
      {changed && <SavePopup onSave={save} onCancel={cancel} />}
    </div>
  );
}

/** Bottom sheet opened from a chat's header to pick that chat's background. */
export function ChatBackgroundSheet({ characterId, characterName, onClose }: { characterId: string; characterName: string; onClose: () => void }) {
  const { t } = useT();
  useBackgroundVersion();
  const saved = getChatChoice(characterId);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved;
  const changed = value !== saved;

  useEffect(() => () => setPreview(characterId, null), [characterId]);

  function pick(choice: string) {
    setDraft(choice);
    setPreview(characterId, choice === saved ? null : choice);
  }

  function save() {
    setPreview(characterId, null);
    setChatChoice(characterId, value);
    onClose();
  }

  function close() {
    setPreview(characterId, null);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center">
      <button type="button" aria-label={t("common.close")} onClick={close} className="absolute inset-0 cursor-default bg-black/25" />
      {changed && <SavePopup onSave={save} onCancel={close} />}
      <div
        role="dialog"
        aria-label={t("appearance.bg.chatBackground")}
        className="enter-rise relative flex max-h-[82dvh] w-full max-w-xl flex-col gap-3 rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold text-text-primary">{t("appearance.bg.chatBackground")}</p>
            <p className="truncate text-[0.75rem] text-text-tertiary">{t("appearance.bg.onlyFor", { name: characterName })}</p>
          </div>
          <button type="button" onClick={close} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary active:scale-95">
            {t("common.close")}
          </button>
        </div>
        <div className="overflow-y-auto pb-1">
          <BackgroundGrid allowDefault value={value} onChange={pick} />
        </div>
      </div>
    </div>
  );
}
