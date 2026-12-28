import { useMemo, useState } from "react";
import { Segmented } from "../screens/profile/ui";
import type { AdminData } from "./admin.repository";
import { escalationStatusLabel, formatWhen, levelLabel, reference } from "./adminText";
import { ActionList } from "./ActionList";
import { Block, Card, Chip, Muted } from "./adminUi";

type Filter = "all" | "done" | "notdone";

/** What Synthia really did, what she only recommended, and what she is allowed to do. Read only. */
export function ActivityView({ data, onOpenCase }: { data: AdminData; onOpenCase: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const shown = useMemo(
    () =>
      data.actions.filter((a) => {
        if (filter === "all") return true;
        if (filter === "done") return a.outcome === "performed";
        return a.outcome !== "performed";
      }),
    [data.actions, filter]
  );
  const withAdvice = data.escalations.filter((e) => e.recommendedAction.trim() !== "");

  return (
    <div className="flex flex-col gap-5">
      <Block title="Recorded actions">
        <Segmented
          label="Show actions"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "done", label: "Done" },
            { value: "notdone", label: "Not done" },
          ]}
        />
        <ActionList actions={shown} empty="No actions are recorded here." />
        <Muted>"Done" means it really happened. "Not done" means Synthia only asked, recommended, refused or failed.</Muted>
      </Block>

      <Block title="Recommendations Synthia made">
        {withAdvice.length === 0 ? (
          <Muted>She has not recommended anything yet.</Muted>
        ) : (
          <div className="flex flex-col gap-2">
            {withAdvice.slice(0, 20).map((item) => (
              <Card key={item.id} onClick={() => onOpenCase(item.id)}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone={item.status === "open" ? "accent" : "good"}>{escalationStatusLabel(item.status)}</Chip>
                  <Chip>Recommendation only</Chip>
                  <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(item.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-[0.88rem] leading-snug text-text-primary">{item.recommendedAction}</p>
                <p className="text-[0.72rem] text-text-tertiary">Case {reference(item.id)}</p>
              </Card>
            ))}
          </div>
        )}
      </Block>

      <Block title="What Synthia is allowed to do">
        <div className="flex flex-col gap-2">
          {data.capabilities.map((capability) => (
            <Card key={capability.key}>
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip tone={capability.level === "independent" ? "good" : capability.level === "unavailable" ? "coral" : "accent"}>{levelLabel(capability.level)}</Chip>
                {!capability.implemented && <Chip>Not built yet</Chip>}
                {!capability.enabled && <Chip>Switched off</Chip>}
              </div>
              <p className="text-[0.9rem] font-medium text-text-primary">{capability.label}</p>
              {capability.description && <p className="text-[0.8rem] leading-snug text-text-secondary">{capability.description}</p>}
            </Card>
          ))}
        </div>
        <Muted>These are set in the database. This screen only shows them.</Muted>
      </Block>
    </div>
  );
}
