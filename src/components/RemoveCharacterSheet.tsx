import { useState } from "react";
import { removalErrorCode, retireCharacter } from "../characters/character.service";
import { removalCopy } from "../characters/removalCopy";
import type { CharacterPreview } from "../data/characters";
import { SheetHandle } from "./PictureSheetParts";

interface RemoveCharacterSheetProps {
  userId: string;
  character: CharacterPreview;
  onClose: () => void;
  /** Called with the character after it has been removed, so every screen can stop offering it. */
  onRemoved: (updated: CharacterPreview) => void;
}

/**
 * Confirmation for removing a character. It says plainly what will and will not happen before anything is done:
 * nothing is deleted, past chats stay readable, new chats and messages stop. The server makes the real decision
 * and can still refuse (someone else has chats with the character, or a report about it is open).
 */
export function RemoveCharacterSheet({ userId, character, onClose, onRemoved }: RemoveCharacterSheetProps) {
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = character.name;

  async function remove() {
    if (!understood || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await retireCharacter(userId, character);
      onRemoved(updated);
    } catch (e) {
      const code = removalErrorCode(e);
      setError(
        code === "has_other_chats"
          ? removalCopy.errorHasOtherChats(name)
          : code === "under_review"
            ? removalCopy.errorUnderReview(name)
            : removalCopy.errorGeneric
      );
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <button type="button" aria-label="Cancel" onClick={busy ? undefined : onClose} className="absolute inset-0 cursor-default bg-black/50" />
      <div
        role="dialog"
        aria-label={removalCopy.removeCharacterTitle(name)}
        className="enter-rise relative flex max-h-[92dvh] w-full max-w-xl flex-col gap-4 overflow-y-auto rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)]"
      >
        <SheetHandle />
        <p className="text-body font-semibold text-text-primary">{removalCopy.removeCharacterTitle(name)}</p>
        <ol className="flex list-decimal flex-col gap-2 ps-5 text-caption text-text-secondary">
          {removalCopy.removeCharacterLines(name, character.visibility === "public").map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        <label className="flex items-center gap-3 rounded-xl border border-[var(--glass-1-border)] px-3 py-3 text-caption text-text-primary">
          <input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} disabled={busy} className="h-5 w-5 accent-[var(--accent-strong)]" />
          {removalCopy.understand}
        </label>
        {error && (
          <p role="alert" className="rounded-xl bg-[#fdecea] px-3 py-2 text-caption text-[#7a271a] dark:bg-[#3a1d19] dark:text-[#ffb4a8]">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={() => void remove()}
          disabled={!understood || busy}
          className="w-full rounded-full bg-[#c0392b] py-3.5 text-body font-semibold text-white active:scale-[0.98] disabled:opacity-40"
        >
          {busy ? removalCopy.removeCharacterBusy : removalCopy.removeCharacterConfirm(name)}
        </button>
        <button type="button" onClick={onClose} disabled={busy} className="w-full rounded-full py-2.5 text-body font-semibold text-text-secondary active:scale-[0.98] disabled:opacity-50">
          {removalCopy.keep}
        </button>
      </div>
    </div>
  );
}
