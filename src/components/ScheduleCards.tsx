import { useState } from "react";
import { proactiveRepository, proactiveError, formatWhen, type Schedule } from "../proactive/proactive.repository";

interface ScheduleCardsProps {
  drafts: Schedule[];
  characterName: string;
  /** Called after a card is answered, so the list refreshes. */
  onChanged: () => void;
}

/**
 * Offers a character prepared, waiting for the person's own yes. Nothing here is saved for sending until
 * Confirm is tapped. Saying yes in the chat is not enough, the card is what makes it real.
 */
export function ScheduleCards({ drafts, characterName, onChanged }: ScheduleCardsProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(draft: Schedule, accept: boolean) {
    setBusy(draft.id);
    setError(null);
    const result = accept ? await proactiveRepository.confirm(draft.id) : await proactiveRepository.decline(draft.id);
    setBusy(null);
    if (!result.ok && accept) setError(proactiveError(result.error));
    onChanged();
  }

  if (drafts.length === 0) return null;
  return (
    <div className="mt-4 flex flex-col gap-2.5">
      {drafts.map((draft) => (
        <div key={draft.id} role="group" aria-label="Confirm a message from your character" className="flex flex-col gap-2 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3">
          <p className="text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">
            {draft.kind === "reminder" ? "Reminder" : "Check-in afterwards"}
          </p>
          <p className="text-body text-text-primary">
            {characterName} will message you {formatWhen(draft.dueAt)}
            {draft.kind === "reminder" ? " about " : " to ask how "}
            <span className="font-semibold">{draft.title}</span>
            {draft.kind === "reminder" ? "." : " went."}
          </p>
          <p className="text-[0.75rem] text-text-tertiary">Only if you confirm. You can cancel it any time in Profile, Notifications.</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy === draft.id}
              onClick={() => void answer(draft, true)}
              className="flex-1 rounded-full bg-accent-strong px-4 py-2 text-caption font-semibold text-white active:scale-[0.98] disabled:opacity-50"
            >
              Confirm
            </button>
            <button
              type="button"
              disabled={busy === draft.id}
              onClick={() => void answer(draft, false)}
              className="flex-1 rounded-full border border-[var(--glass-1-border)] px-4 py-2 text-caption font-semibold text-text-secondary active:scale-[0.98] disabled:opacity-50"
            >
              No thanks
            </button>
          </div>
        </div>
      ))}
      {error && <p className="px-1 text-caption text-coral">{error}</p>}
    </div>
  );
}
