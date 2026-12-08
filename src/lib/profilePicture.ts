import { supabase } from "./supabase";
import { AVATAR_BUCKET } from "../characters/character.repository";

/**
 * A person's own profile picture.
 *
 * The file lives in the owner's own folder of the existing public avatar bucket
 * (<user id>/profile-<time>.webp), where the bucket's rules already let only that person add or change files.
 * Only the picture's address is kept on the account (user metadata, key avatar_url). The image itself is never
 * stored in metadata or in the browser.
 */

const FILE_PREFIX = "profile-";

/** Where a new picture goes. A fresh name each time, so a changed picture is never shown from an old cache. */
export function profilePicturePath(userId: string, mime: string, now: number = Date.now()): string {
  const ext = mime === "image/jpeg" ? "jpg" : "webp";
  return `${userId}/${FILE_PREFIX}${now}.${ext}`;
}

/**
 * The storage path inside the bucket for one of this person's own profile pictures, or null for anything else
 * (another person's file, a character's picture, a different address). Used before every delete.
 */
export function ownPicturePath(userId: string, publicUrl: string | null | undefined): string | null {
  if (!publicUrl) return null;
  const marker = `/${AVATAR_BUCKET}/`;
  const at = publicUrl.indexOf(marker);
  if (at < 0) return null;
  let path: string;
  try {
    path = decodeURIComponent(publicUrl.slice(at + marker.length).split("?")[0]);
  } catch {
    return null;
  }
  return path.startsWith(`${userId}/${FILE_PREFIX}`) && !path.slice(userId.length + 1).includes("/") ? path : null;
}

/** Stores the picture and returns its public address. Throws if the upload fails. */
export async function uploadProfilePicture(userId: string, blob: Blob): Promise<string> {
  const path = profilePicturePath(userId, blob.type);
  const { error } = await supabase.storage.from(AVATAR_BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
  if (error) throw error;
  return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Deletes one of this person's own earlier pictures. Best effort: false when nothing was removed. */
export async function removeProfilePictureFile(userId: string, publicUrl: string | null | undefined): Promise<boolean> {
  const path = ownPicturePath(userId, publicUrl);
  if (!path) return false;
  try {
    const { data, error } = await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    return !error && Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

type SavePicture = (url: string | null) => Promise<{ error: string | null }>;

/**
 * Uploads a new picture, attaches it to the account and tidies up. If attaching fails, the uploaded file is
 * removed again so nothing is left behind. The earlier picture is only removed after the new one is saved.
 * Returns the new address, or throws an Error whose message is "upload_failed" or "save_failed".
 */
export async function changeProfilePicture(userId: string, previousUrl: string | null | undefined, blob: Blob, save: SavePicture): Promise<string> {
  let url: string;
  try {
    url = await uploadProfilePicture(userId, blob);
  } catch {
    throw new Error("upload_failed");
  }
  const { error } = await save(url);
  if (error) {
    await removeProfilePictureFile(userId, url);
    throw new Error("save_failed");
  }
  if (previousUrl && previousUrl !== url) await removeProfilePictureFile(userId, previousUrl);
  return url;
}

/** Takes the picture off the account first (so it disappears at once), then deletes the file. */
export async function removeProfilePicture(userId: string, previousUrl: string | null | undefined, save: SavePicture): Promise<void> {
  const { error } = await save(null);
  if (error) throw new Error("save_failed");
  await removeProfilePictureFile(userId, previousUrl);
}
