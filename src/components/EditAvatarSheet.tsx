import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useT } from "../i18n";
import { AVATAR_LIBRARY } from "../characters/avatarLibrary";
import { changeCharacterAvatar, type AvatarChoice } from "../characters/character.service";
import type { CharacterPreview } from "../data/characters";
import {
  checkImageFile,
  checkImageSize,
  clampCrop,
  displayedSize,
  loadImageFromFile,
  MAX_OUTPUT_BYTES,
  renderCrop,
  type CropState,
} from "../lib/avatarImage";
import { CameraIcon, CheckIcon, FileIcon, ImageIcon } from "./icons";
import { CharacterPortrait } from "./CharacterPortrait";

interface EditAvatarSheetProps {
  userId: string;
  character: CharacterPreview;
  onSaved: (updated: CharacterPreview) => void;
  onClose: () => void;
  /**
   * Used while a character is still being created: it receives the chosen picture and returns it as a preview,
   * instead of saving to an existing character. When left out, the sheet saves to the character as before.
   */
  choose?: (choice: AvatarChoice) => Promise<CharacterPreview>;
  title?: string;
  confirmLabel?: string;
}

type Picked =
  | { kind: "library"; url: string }
  | { kind: "file"; img: HTMLImageElement; objectUrl: string };

const FRAME = 256;

/**
 * Change a character's picture: pick from Synthia's library, upload a picture, or take a photo.
 * Uploaded pictures can be moved and zoomed before saving. Only the picture changes, never anything else
 * about the character.
 */
export function EditAvatarSheet({ userId, character, onSaved, onClose, choose, title, confirmLabel }: EditAvatarSheetProps) {
  const { t } = useT();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [showLibrary, setShowLibrary] = useState(false);
  const [crop, setCrop] = useState<CropState>({ zoom: 1, x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);

  // Free the temporary address of an uploaded picture when it is replaced or the sheet closes.
  useEffect(() => {
    return () => {
      if (picked?.kind === "file") URL.revokeObjectURL(picked.objectUrl);
    };
  }, [picked]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    const problem = checkImageFile(file);
    if (problem) return setError(problem);
    try {
      const { img, url } = await loadImageFromFile(file);
      const tooSmall = checkImageSize(img.naturalWidth, img.naturalHeight);
      if (tooSmall) {
        URL.revokeObjectURL(url);
        return setError(tooSmall);
      }
      setShowLibrary(false);
      setCrop({ zoom: 1, x: 0, y: 0 });
      setPicked({ kind: "file", img, objectUrl: url });
    } catch {
      setError(t("character.avatar.errOpen"));
    }
  }

  function applyCrop(next: CropState) {
    if (picked?.kind !== "file") return;
    setCrop(clampCrop(picked.img.naturalWidth, picked.img.naturalHeight, FRAME, next));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (picked?.kind !== "file") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchStart.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: crop.zoom };
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(event.pointerId);
    if (!before || picked?.kind !== "file") return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && pinchStart.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      applyCrop({ ...crop, zoom: pinchStart.current.zoom * (dist / Math.max(1, pinchStart.current.dist)) });
    } else if (pointers.current.size === 1) {
      applyCrop({ ...crop, x: crop.x + (event.clientX - before.x), y: crop.y + (event.clientY - before.y) });
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinchStart.current = null;
  }

  async function save() {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      let choice: AvatarChoice;
      if (picked.kind === "library") {
        choice = { kind: "url", url: picked.url };
      } else {
        const blob = await renderCrop(picked.img, FRAME, crop);
        if (blob.size > MAX_OUTPUT_BYTES) throw new Error("too_big");
        choice = { kind: "file", blob };
      }
      const updated = choose ? await choose(choice) : await changeCharacterAvatar(userId, character, choice);
      onSaved(updated);
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      setError(
        message === "not_owner"
          ? t("character.avatar.errNotOwner")
          : message === "too_big"
            ? t("character.avatar.errTooBig")
            : t("character.avatar.errSave")
      );
      setBusy(false);
    }
  }

  const file = picked?.kind === "file" ? picked : null;
  const shown = file ? displayedSize(file.img.naturalWidth, file.img.naturalHeight, FRAME, crop.zoom) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label={t("common.cancel")} onClick={busy ? undefined : onClose} className="absolute inset-0 cursor-default bg-black/50" />
      <div
        role="dialog"
        aria-label={t("character.changePicture")}
        className="enter-rise relative flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <div className="flex items-center gap-2">
          <p className="flex-1 text-body font-semibold text-text-primary">{title ?? t("character.avatar.title", { name: character.name })}</p>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary active:scale-95 disabled:opacity-50">
            {t("common.cancel")}
          </button>
        </div>

        {/* Preview. A picture from the device can be dragged and zoomed here. */}
        <div className="flex flex-col items-center gap-2">
          {file && shown ? (
            <div
              role="img"
              aria-label={t("character.avatar.dragAria")}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              className="relative cursor-grab touch-none select-none overflow-hidden rounded-[1.5rem] border border-[var(--glass-1-border)] bg-black"
              style={{ width: FRAME, height: FRAME }}
            >
              <img
                src={file.objectUrl}
                alt=""
                draggable={false}
                className="pointer-events-none absolute max-w-none"
                style={{ width: shown.w, height: shown.h, left: FRAME / 2 + crop.x - shown.w / 2, top: FRAME / 2 + crop.y - shown.h / 2 }}
              />
            </div>
          ) : (
            <div className="overflow-hidden rounded-[1.5rem] border border-[var(--glass-1-border)]" style={{ width: FRAME, height: FRAME }}>
              <CharacterPortrait
                id={character.id}
                name={character.name}
                hue={character.hue}
                motif={character.motif}
                imageUrl={picked?.kind === "library" ? picked.url : character.avatarUrl}
                size="fill"
              />
            </div>
          )}
          {file ? (
            <div className="flex w-full max-w-[16rem] flex-col gap-1">
              <input
                type="range"
                min={1}
                max={4}
                step={0.01}
                value={crop.zoom}
                aria-label={t("character.avatar.zoom")}
                onChange={(event) => applyCrop({ ...crop, zoom: Number(event.target.value) })}
                className="w-full accent-[var(--accent-strong)]"
              />
              <p className="text-center text-[0.75rem] text-text-tertiary">{t("character.avatar.dragHint")}</p>
            </div>
          ) : (
            <p className="text-[0.75rem] text-text-tertiary">{picked ? t("character.avatar.looksLike") : t("character.avatar.current")}</p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => setShowLibrary((v) => !v)} className={`flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-[0.8rem] font-semibold text-text-primary active:scale-[0.98] ${showLibrary ? "border-accent-strong" : "border-[var(--glass-1-border)]"}`}>
            <ImageIcon className="h-6 w-6" />
            {t("character.avatar.chooseAvatar")}
          </button>
          <button type="button" onClick={() => uploadRef.current?.click()} className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--glass-1-border)] px-2 py-3 text-[0.8rem] font-semibold text-text-primary active:scale-[0.98]">
            <FileIcon className="h-6 w-6" />
            {t("character.avatar.upload")}
          </button>
          <button type="button" onClick={() => cameraRef.current?.click()} className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--glass-1-border)] px-2 py-3 text-[0.8rem] font-semibold text-text-primary active:scale-[0.98]">
            <CameraIcon className="h-6 w-6" />
            {t("character.avatar.takePhoto")}
          </button>
        </div>
        <input ref={uploadRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="user" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />

        {showLibrary && (
          <div className="grid grid-cols-4 gap-2" role="listbox" aria-label={t("character.avatar.library")}>
            {AVATAR_LIBRARY.map((avatar) => {
              const on = picked?.kind === "library" && picked.url === avatar.url;
              return (
                <button
                  key={avatar.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  aria-label={avatar.label}
                  onClick={() => { setError(null); setPicked({ kind: "library", url: avatar.url }); }}
                  className={`relative aspect-square overflow-hidden rounded-2xl border-2 active:scale-95 ${on ? "border-accent-strong" : "border-transparent"}`}
                >
                  <img src={avatar.url} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
                  {on && (
                    <span className="absolute end-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent-strong text-white">
                      <CheckIcon className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-[#fdecea] px-3 py-2 text-caption text-[#7a271a] dark:bg-[#3a1d19] dark:text-[#ffb4a8]">
            {error}
          </p>
        )}

        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 rounded-full border border-[var(--glass-1-border)] px-4 py-3 text-caption font-semibold text-text-primary active:scale-[0.98] disabled:opacity-50">
            {t("common.cancel")}
          </button>
          <button type="button" onClick={() => void save()} disabled={!picked || busy} className="flex-[1.4] rounded-full bg-accent-strong px-4 py-3 text-caption font-semibold text-white active:scale-[0.98] disabled:opacity-50">
            {busy ? t("common.saving") : (confirmLabel ?? t("character.avatar.saveChanges"))}
          </button>
        </div>
      </div>
    </div>
  );
}
