import { isSupabaseConfigured } from "../lib/supabase";
import { parseData, type WizardData } from "../create/wizard.logic";
import { characterRepository } from "./character.repository";
import { draftRepository, type DraftRow } from "./draft.repository";

// Draft Service -> Draft Repository -> Supabase. A draft is never a character: it is stored apart, so it cannot
// be listed, published, found in Discover or chatted with until the person presses Create character.

export interface Draft {
  id: string;
  data: WizardData;
  /** The step the person was on, 1 to 6. */
  step: number;
  updatedAt: string;
}

function toDraft(row: DraftRow): Draft {
  return { id: row.id, data: parseData(row.data), step: Math.min(6, Math.max(1, row.step)), updatedAt: row.updated_at };
}

export async function listDrafts(ownerId: string): Promise<Draft[]> {
  if (!isSupabaseConfigured) return [];
  return (await draftRepository.list(ownerId)).map(toDraft);
}

/**
 * Saves progress. With an id it updates that draft, so saving twice never makes a second copy. If that draft was
 * deleted meanwhile, a new one is started instead of failing.
 */
export async function saveDraft(ownerId: string, draft: { id: string | null; data: WizardData; step: number }): Promise<Draft> {
  if (draft.id) {
    const updated = await draftRepository.update(draft.id, ownerId, draft.data, draft.step);
    if (updated) return toDraft(updated);
  }
  return toDraft(await draftRepository.insert(ownerId, draft.data, draft.step));
}

export async function deleteDraft(ownerId: string, id: string): Promise<void> {
  await draftRepository.remove(id, ownerId);
}

/** Stores a picked or taken picture in the owner's own folder before the character exists, and returns its address. */
export async function uploadNewAvatar(userId: string, blob: Blob): Promise<string> {
  return characterRepository.uploadAvatarFile(userId, "new", blob);
}
