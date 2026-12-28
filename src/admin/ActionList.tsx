import type { SynthiaAction } from "./admin.repository";
import { OUTCOME_LABEL, actionDetail, actionName, actorLabel, formatWhen } from "./adminText";
import { Card, Chip } from "./adminUi";

/** One line per recorded action. It always says who did it and whether it really happened. */
export function ActionList({ actions, empty }: { actions: SynthiaAction[]; empty: string }) {
  if (actions.length === 0) return <p className="px-1 text-[0.85rem] text-text-secondary">{empty}</p>;
  return (
    <div className="flex flex-col gap-2">
      {actions.map((action) => {
        const detail = actionDetail(action);
        return (
          <Card key={action.id}>
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone={action.outcome === "performed" ? "good" : action.outcome === "refused" || action.outcome === "failed" ? "coral" : "accent"}>
                {OUTCOME_LABEL[action.outcome] ?? action.outcome}
              </Chip>
              <Chip>{actorLabel(action)}</Chip>
              <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(action.createdAt)}</span>
            </div>
            <p className="text-[0.92rem] font-medium text-text-primary">{actionName(action.key)}</p>
            {detail && <p className="whitespace-pre-wrap break-words text-[0.8rem] leading-snug text-text-secondary">{detail}</p>}
          </Card>
        );
      })}
    </div>
  );
}
