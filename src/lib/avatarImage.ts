/** Picture rules and the maths for the crop box. Kept free of the screen so it can be tested on its own. */

export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"] as
const;
/** What a person may pick. The saved picture is shrunk to 512 px, so this is only a sanity limit. */
export const MAX_INPUT_BYTES = 12 * 1024 * 1024;
/** The storage bucket accepts up to 2 MB. */
export const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
export const MIN_SIDE = 200;
export const OUTPUT_SIZE = 512;

/** A friendly reason the file cannot be used, or null when it is fine. */
export function checkImageFile(file: { type: string;size: number }): string | null {
  if (!file.type || !(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    return "That file type isn't supported. Please choose a JPEG, PNG or WebP picture.";
  }
  if (file.size <= 0) return "That file looks empty. Please choose another picture.";
  if (file.size > MAX_INPUT_BYTES) return "That picture is too big. Please choose one under 12 MB.";
  return null;
}

export function checkImageSize(width: number, height: number): string | null {
  if (Math.min(width, height) < MIN_SIDE) return `That picture is too small. Please choose one at least ${MIN_SIDE} px wide and tall.`;
  return null;
}

export interface CropState {
  /** 1 fits the shorter side to the frame, higher zooms in. */
  zoom: number;
  /** How far the picture's centre is from the frame's centre, in frame pixels. */
  x: number;
  y: number;
}

/** Size of the picture on screen for this zoom. */
export function displayedSize(imgW: number, imgH: number, frame: number, zoom: number): { w: number;h: number;scale: number } {
  const scale = (frame / Math.min(imgW, imgH)) * zoom;
  return { w: imgW * scale, h: imgH * scale, scale };
}

/** Keeps the frame fully covered by the picture, so there are never empty edges. */
export function clampCrop(imgW: number, imgH: number, frame: number, crop: CropState): CropState {
  const zoom = Math.min(4, Math.max(1, crop.zoom));
  const { w, h } = displayedSize(imgW, imgH, frame, zoom);
  const maxX = Math.max(0, (w - frame) / 2);
  const maxY = Math.max(0, (h - frame) / 2);
  return { zoom, x: Math.min(maxX, Math.max(-maxX, crop.x)), y: Math.min(maxY, Math.max(-maxY, crop.y)) };
}

/** The square part of the original picture that is inside the frame. */
export function cropSource(imgW: number, imgH: number, frame: number, crop: CropState): { sx: number;sy: number;size: number } {
  const c = clampCrop(imgW, imgH, frame, crop);
  const { scale } = displayedSize(imgW, imgH, frame, c.zoom);
  const size = frame / scale;
  return { sx: imgW / 2 - c.x / scale - size / 2, sy: imgH / 2 - c.y / scale - size / 2, size };
}

/** Draws the chosen square into a 512 px WebP (JPEG if the browser cannot write WebP). */
export async function renderCrop(img: CanvasImageSource & { width: number;height: number }, frame: number, crop: CropState): Promise < Blob > {
  const { sx, sy, size } = cropSource(img.width, img.height, frame, crop);
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no_canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, size, size, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
  const blob = await new Promise < Blob | null > ((resolve) => canvas.toBlob(resolve, "image/webp", 0.88));
  if (blob && blob.type === "image/webp") return blob;
  const jpeg = await new Promise < Blob | null > ((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!jpeg) throw new Error("encode_failed");
  return jpeg;
}

/** Loads a picture from a chosen file. Rejects if the browser cannot read it as an image. */
export function loadImageFromFile(file: File): Promise < { img: HTMLImageElement;url: string } > {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable_image"));
    };
    img.src = url;
  });
}