import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../auth/AuthProvider";
import { useT } from "../i18n";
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
import { changeProfilePicture, removeProfilePicture } from "../lib/profilePicture";
import { readUserProfile } from "../lib/userProfile";
import { CameraIcon, FileIcon } from "./icons";
import { UserAvatar } from "./UserAvatar";

const FRAME = 256;

interface Picked {
  img: HTMLImageElement;
  objectUrl: string;
}

/**
 * Change or remove your own profile picture: upload one, or take a photo, then drag and zoom it inside a
 * round frame and see exactly how it will look before saving. Pictures are shrunk to 512 px before upload.
 */
export function EditProfilePictureSheet({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const { user, savePicture } = useAuth();
  const profile = readUserProfile(user);
  const userId = user?.id ?? "";
  const [picked, setPicked] = useState<Picked | null>(null);
  const [crop, setCrop] = useState<CropState>({ zoom: 1, x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);

  // Free the temporary address of a chosen picture when it is replaced or the sheet closes.
  useEffect(() => {
    return () => {
      if (picked) URL.revokeObjectURL(picked.objectUrl);
    };
  }, [picked]);

  async function onFile(file: File | undefined) {
    if (!file || busy) return;
    setError(null);
    setConfirmRemove(false);
    const problem = checkImageFile(file);
    if (problem) return setError(problem);
    try {
      const { img, url } = await loadImageFromFile(file);
      const tooSmall = checkImageSize(img.naturalWidth, img.naturalHeight);
      if (tooSmall) {
        URL.revokeObjectURL(url);
        return setError(tooSmall);
      }
      setCrop({ zoom: 1, x: 0, y: 0 });
      setPicked({ img, objectUrl: url });
    } catch {
      setError(t("profile.picture.openFail"));
    }
  }

  function applyCrop(next: CropState) {
    if (!picked) return;
    setCrop(clampCrop(picked.img.naturalWidth, picked.img.naturalHeight, FRAME, next));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!picked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchStart.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: crop.zoom };
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(event.pointerId);
    if (!before || !picked) return;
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
    if (!picked || busy || !userId) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await renderCrop(picked.img, FRAME, crop);
      if (blob.size > MAX_OUTPUT_BYTES) throw new Error("too_big");
      await changeProfilePicture(userId, profile.avatarUrl, blob, savePicture);
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      setError(
        message === "too_big"
          ? t("profile.picture.tooBig")
          : message === "upload_failed"
            ? t("profile.picture.uploadFailed")
            : message === "save_failed"
              ? t("profile.picture.attachFailed")
              : t("profile.picture.saveFailed")
      );
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || !userId) return;
    setBusy(true);
    setError(null);
    try {
      await removeProfilePicture(userId, profile.avatarUrl, savePicture);
      onClose();
    } catch {
      setError(t("profile.picture.removeFailed"));
      setBusy(false);
      setConfirmRemove(false);
    }
  }

  const shown = picked ? displayedSize(picked.img.naturalWidth, picked.img.naturalHeight, FRAME, crop.zoom) : null;

  // Rendered on the page itself, so no screen animation or scroll area around it can trap or clip the sheet.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label={t("common.cancel")} onClick={busy ? undefined : onClose} className="absolute inset-0 cursor-default bg-black/50" />
      <div
        role="dialog"
        aria-label={t("profile.picture.title")}
        className="enter-rise relative flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <div className="flex items-center gap-2">
          <p className="flex-1 text-body font-semibold text-text-primary">{t("profile.picture.title")}</p>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary active:scale-95 disabled:opacity-50">
            {t("common.cancel")}
          </button>
        </div>

        {/* Preview. A chosen picture can be dragged and zoomed inside the round frame. */}
        <div className="flex flex-col items-center gap-2">
          {picked && shown ? (
            <div
              role="img"
              aria-label={t("profile.picture.dragLabel")}
              data-testid="crop-frame"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              className="relative cursor-grab touch-none select-none overflow-hidden rounded-[1.5rem] bg-black"
              style={{ width: FRAME, height: FRAME }}
            >
              <img
                src={picked.objectUrl}
                alt=""
                draggable={false}
                className="pointer-events-none absolute max-w-none"
                style={{ width: shown.w, height: shown.h, left: FRAME / 2 + crop.x - shown.w / 2, top: FRAME / 2 + crop.y - shown.h / 2 }}
              />
              {/* The part outside the circle is dimmed: that part is not shown anywhere in the app. */}
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full" style={{ boxShadow: "0 0 0 400px rgba(0,0,0,0.55)" }} />
            </div>
          ) : (
            <UserAvatar url={profile.avatarUrl} name={profile.name ?? user?.email ?? ""} className="h-[10rem] w-[10rem] text-[4rem]" />
          )}
          {picked ? (
            <div className="flex w-full max-w-[16rem] flex-col gap-1">
              <input
                type="range"
                min={1}
                max={4}
                step={0.01}
                value={crop.zoom}
                aria-label={t("profile.picture.zoom")}
                onChange={(event) => applyCrop({ ...crop, zoom: Number(event.target.value) })}
                className="w-full accent-[var(--accent-strong)]"
              />
              <p className="text-center text-[0.75rem] text-text-tertiary">{t("profile.picture.dragHint")}</p>
            </div>
          ) : (
            <p className="text-[0.75rem] text-text-tertiary">{profile.avatarUrl ? t("profile.picture.current") : t("profile.picture.none")}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} onClick={() => uploadRef.current?.click()} className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--glass-1-border)] px-2 py-3 text-[0.8rem] font-semibold text-text-primary active:scale-[0.98] disabled:opacity-50">
            <FileIcon className="h-6 w-6" />
            {t("profile.picture.gallery")}
          </button>
          <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()} className="flex flex-col items-center gap-1.5 rounded-2xl border border-[var(--glass-1-border)] px-2 py-3 text-[0.8rem] font-semibold text-text-primary active:scale-[0.98] disabled:opacity-50">
            <CameraIcon className="h-6 w-6" />
            {t("profile.picture.camera")}
          </button>
        </div>
        <input ref={uploadRef} type="file" accept="image/jpeg,image/png,image/webp" hidden data-testid="gallery-input" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="user" hidden data-testid="camera-input" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />

        {error && (
          <p role="alert" className="rounded-xl bg-[#fdecea] px-3 py-2 text-caption text-[#7a271a] dark:bg-[#3a1d19] dark:text-[#ffb4a8]">
            {error}
          </p>
        )}

        {profile.avatarUrl && !picked && (
          confirmRemove ? (
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--glass-1-border)] px-3 py-2.5">
              <p className="flex-1 text-caption text-text-primary">{t("profile.picture.removeAsk")}</p>
              <button type="button" disabled={busy} onClick={() => setConfirmRemove(false)} className="rounded-full px-3 py-1.5 text-caption font-semibold text-text-secondary disabled:opacity-50">
                {t("profile.picture.keep")}
              </button>
              <button type="button" disabled={busy} onClick={() => void remove()} className="rounded-full bg-coral px-3.5 py-1.5 text-caption font-semibold text-white disabled:opacity-50">
                {busy ? t("profile.picture.removing") : t("profile.picture.remove")}
              </button>
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => setConfirmRemove(true)} className="rounded-full border border-[var(--glass-1-border)] px-4 py-3 text-caption font-semibold text-coral active:scale-[0.98] disabled:opacity-50">
              {t("profile.picture.removePicture")}
            </button>
          )
        )}

        {picked && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setPicked(null)} disabled={busy} className="flex-1 rounded-full border border-[var(--glass-1-border)] px-4 py-3 text-caption font-semibold text-text-primary active:scale-[0.98] disabled:opacity-50">
              {t("common.back")}
            </button>
            <button type="button" onClick={() => void save()} disabled={busy} className="flex-[1.4] rounded-full bg-accent-strong px-4 py-3 text-caption font-semibold text-white active:scale-[0.98] disabled:opacity-50">
              {busy ? t("common.saving") : t("profile.picture.savePicture")}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
