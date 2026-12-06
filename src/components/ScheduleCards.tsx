import { useState } from "react";
import { proactiveRepository, proactiveError, formatWhen, toLocalInput, type Schedule } from "../proactive/proactive.repository";

interface ScheduleCardsProps {
  drafts: Schedule[];
  characterName: string;
  /** Called after a card is answered, so the list refreshes. */
  onChanged: () => void;
}

/**
 * Offers a character prepared, waiting for the person's own yes. Nothing here is saved for sending until
 * the person confirms. Saying yes in the chat is not enough, the card is what makes it real.
 * If the time falls inside quiet hours, the card says so and asks for a choice. Quiet hours are never overridden.
 */
function Card({ draft, characterName, onChanged }: { draft: Schedule; characterName: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [custom, setCustom] = useState(toLocalInput(draft.quietEndAt ?? draft.dueAt));

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (!result.ok) setError(proactiveError(result.error));
    onChanged();
  }

  const isReminder = draft.kind === "reminder";
  // The end of quiet hours is only offered when it still leaves room before the event.
  const quietEndWorks =
    draft.quietConflict &&
    draft.quietEndAt &&
    (!isReminder || !draft.eventAt || Date.parse(draft.eventAt) >= Date.parse(draft.quietEndAt) + 5 * 60e3);

  const primary = "flex-1 rounded-full bg-accent-strong px-4 py-2 text-caption font-semibold text-white active:scale-[0.98] disabled:opacity-50";
  const secondary = "flex-1 rounded-full border border-[var(--glass-1-border)] px-4 py-2 text-caption font-semibold text-text-secondary active:scale-[0.98] disabled:opacity-50";

  return (
    <div role="group" aria-label="Confirm a message from your character" className="flex flex-col gap-2 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3">
      <p className="text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">{isReminder ? "Reminder" : "Check-in afterwards"}</p>
      <p className="text-body text-text-primary">
        {characterName} will message you {formatWhen(draft.dueAt)}
        {isReminder ? " about " : " to ask how "}
        <span className="font-semibold">{draft.title}</span>
        {isReminder ? "." : " went."}
      </p>

      {draft.quietConflict && (
        <p className="rounded-xl bg-[color-mix(in_srgb,var(--sky-400)_14%,transparent)] px-3 py-2 text-caption text-text-primary">
          {formatWhen(draft.dueAt)} is inside your quiet hours, so nothing can be sent then. Choose when it should go out.
        </p>
      )}

      {picking && (
        <input
          type="datetime-local"
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          className="rounded-xl border border-[var(--glass-1-border)] bg-transparent px-3 py-2 text-body text-text-primary focus:outline-none"
        />
      )}

      <p className="text-[0.75rem] text-text-tertiary">
        {isReminder
          ? `Only if you confirm. ${characterName} will also check in afterwards to hear how it went. You can cancel either any time in Profile, Notifications.`
          : "Only if you confirm. You can cancel it any time in Profile, Notifications."}
      </p>

      <div className="flex flex-wrap gap-2">
        {picking ? (
          <button type="button" disabled={busy || !custom} onClick={() => void run(() => proactiveRepository.confirm(draft.id, "custom", custom))} className={primary}>
            Confirm this time
          </button>
        ) : draft.quietConflict ? (
          quietEndWorks && (
            <button type="button" disabled={busy} onClick={() => void run(() => proactiveRepository.confirm(draft.id, "quiet_end"))} className={primary}>
              Send at {formatWhen(draft.quietEndAt as string)}
            </button>
          )
        ) : (
          <button type="button" disabled={busy} onClick={() => void run(() => proactiveRepository.confirm(draft.id, "keep"))} className={primary}>
            Confirm
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => setPicking((value) => !value)} className={secondary}>
          {picking ? "Back" : draft.quietConflict ? "Pick another time" : "Change time"}
        </button>
        <button type="button" disabled={busy} onClick={() => void run(() => proactiveRepository.decline(draft.id))} className={secondary}>
          No thanks
        </button>
      </div>
      {error && <p className="text-caption text-coral">{error}</p>}
    </div>
  );
}

export function ScheduleCards({ drafts, characterName, onChanged }: ScheduleCardsProps) {
  if (drafts.length === 0) return null;
  return (
    <div className="mt-4 flex flex-col gap-2.5">
      {drafts.map((draft) => (
        <Card key={draft.id} draft={draft} characterName={characterName} onChanged={onChanged} />
      ))}
    </div>
  );
}
