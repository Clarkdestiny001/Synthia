import { useState } from "react";
import { proactiveRepository, proactiveError, formatWhen, toLocalInput, type Schedule } from "../proactive/proactive.repository";
import { useT } from "../i18n";
import { quietEndWorks as quietEndOk, shownSendAt } from "../proactive/cardTimes";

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
  const { t } = useT();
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
  const quietEndWorks = quietEndOk(draft);

  // The title is set in bold, wherever the language puts it in the sentence.
  const sentence = t(isReminder ? "proactive.card.reminderLine" : "proactive.card.checkinLine", {
    name: characterName,
    // Inside quiet hours the sentence names the delivery time the main button schedules. The time that was asked for
    // is named, as unusable, by the quiet hours notice below.
    when: formatWhen(shownSendAt(draft)),
    title: "\u0001",
  }).split("\u0001");

  const primary = "flex-1 rounded-full bg-accent-strong px-4 py-2 text-caption font-semibold text-white active:scale-[0.98] disabled:opacity-50";
  const secondary = "flex-1 rounded-full border border-[var(--glass-1-border)] px-4 py-2 text-caption font-semibold text-text-secondary active:scale-[0.98] disabled:opacity-50";

  return (
    <div role="group" aria-label={t("proactive.card.aria")} className="flex flex-col gap-2 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3">
      <p className="text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">{isReminder ? t("proactive.card.reminder") : t("proactive.card.checkin")}</p>
      <p className="text-body text-text-primary">
        {sentence[0]}
        <bdi className="font-semibold">{draft.title}</bdi>
        {sentence[1]}
      </p>

      {draft.quietConflict && (
        <p className="rounded-xl bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] px-3 py-2 text-caption text-text-primary">
          {t("proactive.card.quietConflict", { when: formatWhen(draft.dueAt) })}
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
        {isReminder ? t("proactive.card.noteReminder", { name: characterName }) : t("proactive.card.noteCheckin")}
      </p>

      <div className="flex flex-wrap gap-2">
        {picking ? (
          <button type="button" disabled={busy || !custom} onClick={() => void run(() => proactiveRepository.confirm(draft.id, "custom", custom))} className={primary}>
            {t("proactive.card.confirmTime")}
          </button>
        ) : draft.quietConflict ? (
          quietEndWorks && (
            <button type="button" disabled={busy} onClick={() => void run(() => proactiveRepository.confirm(draft.id, "quiet_end"))} className={primary}>
              {t("proactive.card.sendAt", { when: formatWhen(draft.quietEndAt as string) })}
            </button>
          )
        ) : (
          <button type="button" disabled={busy} onClick={() => void run(() => proactiveRepository.confirm(draft.id, "keep"))} className={primary}>
            {t("proactive.card.confirm")}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => setPicking((value) => !value)} className={secondary}>
          {picking ? t("common.back") : draft.quietConflict ? t("proactive.card.otherTime") : t("proactive.card.changeTime")}
        </button>
        <button type="button" disabled={busy} onClick={() => void run(() => proactiveRepository.decline(draft.id))} className={secondary}>
          {t("proactive.card.decline")}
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
