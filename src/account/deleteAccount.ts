import { supabase } from "../lib/supabase";

/** Both buckets keep each person's files in a folder named after their account id. */
const BUCKETS = ["character-avatars", "attachments"] as const;
const PAGE = 100;
const MAX_DEPTH = 4;

export type DeleteAccountResult = { ok: true } | { ok: false; reason: "files" | "admin" | "failed" };

/** Every file path under one folder, including files in sub folders. Throws if the storage service refuses. */
async function listFiles(bucket: string, folder: string, depth = 0): Promise<string[]> {
  const found: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: PAGE, offset });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const path = `${folder}/${entry.name}`;
      // A folder has no id. Anything deeper than a few levels is not something the app ever creates.
      if (entry.id === null || entry.id === undefined) {
        if (depth < MAX_DEPTH) found.push(...(await listFiles(bucket, path, depth + 1)));
      } else {
        found.push(path);
      }
    }
    if (entries.length < PAGE) break;
  }
  return found;
}

/** Removes the person's own files. Throws if any of them could not be removed. */
async function removeOwnFiles(userId: string): Promise<void> {
  for (const bucket of BUCKETS) {
    const paths = await listFiles(bucket, userId);
    for (let i = 0; i < paths.length; i += PAGE) {
      const { error } = await supabase.storage.from(bucket).remove(paths.slice(i, i + PAGE));
      if (error) throw error;
    }
  }
}

/**
 * Deletes the signed in person's account. Files first: once the account is gone the storage service no longer knows who
 * they are. If a file can not be removed the account is left alone, so nothing public is left behind by a half done delete.
 * The server asks for the confirm word again.
 */
export async function deleteMyAccount(userId: string): Promise<DeleteAccountResult> {
  try {
    await removeOwnFiles(userId);
  } catch {
    return { ok: false, reason: "files" };
  }
  try {
    const { data, error } = await supabase.rpc("delete_my_account", { p_confirm: "DELETE" });
    if (error) return { ok: false, reason: "failed" };
    const reply = data as { ok?: boolean; reason?: string } | null;
    if (reply?.ok === true) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      return { ok: true };
    }
    return { ok: false, reason: reply?.reason === "admin_account" ? "admin" : "failed" };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
