import { useEffect, useState } from "react";
import { tr } from "../i18n";
import type { TranslationKey } from "../i18n";

/**
 * Backgrounds for the whole app and for each chat.
 *
 * A choice is a short text:
 *   "none"         no picture, the normal look
 *   "default"      (chats only) follow the app background
 *   "<id>"         one of the built in pictures below
 *   "upload:<id>"  a photo the person added
 *
 * Choices and uploaded photos are saved on this device (localStorage). Photos
 * are shrunk before saving so they stay small. Nothing is sent to the server.
 */

export interface BuiltinBackground {
  id: string;
  label: string;
}

export const BUILTIN_BACKGROUNDS: BuiltinBackground[] = [
  { id: "space", label: "Space" },
  { id: "reef", label: "Reef" },
  { id: "bunny", label: "Bunny" },
  { id: "skater", label: "Skater" },
  { id: "headphones", label: "Headphones" },
  { id: "panda", label: "Panda" },
  { id: "soccer", label: "Soccer" },
  { id: "basketball", label: "Basketball" },
  { id: "golden-field", label: "Golden field" },
  { id: "kitten", label: "Kitten" },
  { id: "puppy", label: "Puppy" },
  { id: "lake", label: "Lake" },
  { id: "misty-pines", label: "Misty pines" },
  { id: "green-hills", label: "Green hills" },
  { id: "lavender", label: "Lavender" },
  { id: "beach", label: "Beach" },
  { id: "cherry-blossom", label: "Cherry blossom" },
];

export interface UploadedBackground {
  id: string;
  dataUrl: string;
}

/** The name shown for a built in picture, in the interface language. The id (stored) stays as is. */
const BACKGROUND_LABEL_KEYS: Record < string, TranslationKey > = {
  space: "appearance.bg.space",
  reef: "appearance.bg.reef",
  bunny: "appearance.bg.bunny",
  skater: "appearance.bg.skater",
  headphones: "appearance.bg.headphones",
  panda: "appearance.bg.panda",
  soccer: "appearance.bg.soccer",
  basketball: "appearance.bg.basketball",
  "golden-field": "appearance.bg.goldenField",
  kitten: "appearance.bg.kitten",
  puppy: "appearance.bg.puppy",
  lake: "appearance.bg.lake",
  "misty-pines": "appearance.bg.mistyPines",
  "green-hills": "appearance.bg.greenHills",
  lavender: "appearance.bg.lavender",
  beach: "appearance.bg.beach",
  "cherry-blossom": "appearance.bg.cherryBlossom",
};

export function backgroundLabel(item: BuiltinBackground): string {
  const key = BACKGROUND_LABEL_KEYS[item.id];
  return key ? tr(key) : item.label;
}

export const MAX_UPLOADS = 6;

const APP_KEY = "synthia-bg-app";
const CHAT_PREFIX = "synthia-bg-chat:";
const UPLOADS_KEY = "synthia-bg-uploads";
const CHANGE_EVENT = "synthia-bg-change";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): boolean {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

export function getUploads(): UploadedBackground[] {
  const raw = read(UPLOADS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is UploadedBackground =>
      typeof item === "object" &&
      item !== null &&
      typeof(item as UploadedBackground).id === "string" &&
      typeof(item as UploadedBackground).dataUrl === "string"
    );
  } catch {
    return [];
  }
}

export function getAppChoice(): string {
  return read(APP_KEY) || "none";
}

export function getChatChoice(characterId: string): string {
  return read(CHAT_PREFIX + characterId) || "default";
}

export function setAppChoice(choice: string): void {
  write(APP_KEY, choice);
}

export function setChatChoice(characterId: string, choice: string): void {
  write(CHAT_PREFIX + characterId, choice === "default" ? null : choice);
}

/** The picture address for a choice, or null when there is no picture. */
export function resolveBackground(choice: string): string | null {
  if (choice === "none" || choice === "default") return null;
  if (choice.startsWith("upload:")) {
    const id = choice.slice("upload:".length);
    return getUploads().find((item) => item.id === id)?.dataUrl ?? null;
  }
  return BUILTIN_BACKGROUNDS.some((item) => item.id === choice) ? `/backgrounds/${choice}.webp` : null;
}


/**
 * A try-on: shows a choice on screen before it is saved. Lives only in memory,
 * so closing the page or cancelling puts everything back.
 * The scope is "app" or a character id.
 */
const previews = new Map < string,
  string > ();

export function setPreview(scope: string, choice: string | null): void {
  if (choice === null) previews.delete(scope);
  else previews.set(scope, choice);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function appBackgroundNow(): string | null {
  return resolveBackground(previews.get("app") ?? getAppChoice());
}

/** What a chat actually shows: its own choice, or the app background when set to default. */
export function effectiveChatBackground(characterId: string): string | null {
  const chat = previews.get(characterId) ?? getChatChoice(characterId);
  if (chat === "default") return appBackgroundNow();
  return resolveBackground(chat);
}

/** Shrinks a photo and saves it. Returns the new choice, or an error message. */
export async function addUpload(file: File): Promise < { choice: string } | { error: string } > {
  if (!file.type.startsWith("image/")) return { error: tr("appearance.bg.notPhoto") };
  const existing = getUploads();
  if (existing.length >= MAX_UPLOADS) {
    return { error: tr("appearance.bg.limit", { max: MAX_UPLOADS }) };
  }
  
  let dataUrl: string;
  try {
    dataUrl = await shrink(file);
  } catch {
    return { error: tr("appearance.bg.unreadable") };
  }
  
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const saved = write(UPLOADS_KEY, JSON.stringify([...existing, { id, dataUrl }]));
  if (!saved) return { error: tr("appearance.bg.noRoom") };
  return { choice: `upload:${id}` };
}

export function removeUpload(id: string): void {
  write(UPLOADS_KEY, JSON.stringify(getUploads().filter((item) => item.id !== id)));
  const choice = `upload:${id}`;
  if (getAppChoice() === choice) setAppChoice("none");
  try {
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (key && key.startsWith(CHAT_PREFIX) && window.localStorage.getItem(key) === choice) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Resizes to fit 900 by 1600 and saves as a JPEG, so a big camera photo becomes about 150 KB. */
function shrink(file: File): Promise < string > {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 900 / image.width, 1600 / image.height);
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("no canvas"));
        return;
      }
      context.drawImage(image, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("bad image"));
    };
    image.src = url;
  });
}

/** Re-renders when any background choice or upload changes. */
export function useBackgroundVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((value) => value + 1);
    window.addEventListener(CHANGE_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(CHANGE_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  return version;
}