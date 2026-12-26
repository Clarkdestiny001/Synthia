// Which time a reminder card shows, and which time its main button really schedules. Pure, so it can be tested.
// Inside quiet hours the requested time can never be used, so the card, the button and the saved time must all
// speak about the delivery time that the button schedules: the end of quiet hours.
export interface CardTimesInput {
  kind: string;
  dueAt: string;
  eventAt: string | null;
  quietConflict: boolean;
  quietEndAt: string | null;
}

/** The end of quiet hours is only offered when it still leaves room before the event. */
export function quietEndWorks(draft: CardTimesInput): boolean {
  return Boolean(
    draft.quietConflict &&
      draft.quietEndAt &&
      (draft.kind !== "reminder" || !draft.eventAt || Date.parse(draft.eventAt) >= Date.parse(draft.quietEndAt) + 5 * 60e3)
  );
}

/** The time the card's sentence names. It is the time the main button schedules, whenever there is one. */
export function shownSendAt(draft: CardTimesInput): string {
  return quietEndWorks(draft) ? (draft.quietEndAt as string) : draft.dueAt;
}
