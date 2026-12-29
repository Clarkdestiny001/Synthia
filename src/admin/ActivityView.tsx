import { useMemo, useState } from "react";
import { Segmented } from "../screens/profile/ui";
import { adminErrorText, adminRepository, type AdminData } from "./admin.repository";
import { effectiveSafetyStatus, escalationStatusLabel, formatWhen, levelLabel, reference, safetyStatusLabel } from "./adminText";
import { ActionList } from "./ActionList";
import { Block, Card, Chip, ConfirmPanel, Muted, SmallButton } from "./adminUi";
import { ProposalCard } from "./safetyUi";

type Filter = "all" | "done" | "notdone";

/** What Synthia really did, what she only recommended, and what she is allowed to do. Read only. */
export function ActivityView({ data, onOpenCase, onChanged }: { data: AdminData; onOpenCase: (id: string) => void; onChanged: () => Promise<AdminData | null> }) {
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
  const proposals = data.safety.filter((a) => effectiveSafetyStatus(a) === "proposed");
  const activePauses = data.safety.filter((a) => effectiveSafetyStatus(a) === "active");
  const restrictionCap = data.capabilities.find((c) => c.key === "apply_temp_restriction");
  const [switching, setSwitching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const automatic = restrictionCap?.level === "independent";

  async function switchAuthority() {
    setBusy(true);
    setSwitchError(null);
    try {
      await adminRepository.setRestrictionAuthority(automatic ? "owner_approval" : "independent");
      await onChanged();
      setSwitching(false);
    } catch (failure) {
      setSwitchError(adminErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Block title="Waiting for your approval">
        {proposals.length === 0 ? (
          <Muted>Synthia has no chat pause waiting for you.</Muted>
        ) : (
          <div className="flex flex-col gap-2">
            {proposals.map((action) => (
              <ProposalCard key={action.id} action={action} data={data} onChanged={onChanged} />
            ))}
          </div>
        )}
      </Block>

      <Block title="Chat pauses in force">
        {activePauses.length === 0 ? (
          <Muted>No account is paused right now.</Muted>
        ) : (
          <div className="flex flex-col gap-2">
            {activePauses.map((action) => (
              <Card key={action.id}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone="coral">{safetyStatusLabel(action)}</Chip>
                  <span className="ms-auto text-[0.72rem] text-text-tertiary">Account {reference(action.userId)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-[0.85rem] leading-snug text-text-primary">{action.reason}</p>
              </Card>
            ))}
          </div>
        )}
      </Block>

      <Block title="Audit trail, newest first">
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
        {restrictionCap && restrictionCap.implemented && (
          <Card>
            <p className="text-[0.88rem] font-medium text-text-primary">Chat pauses by Synthia: {automatic ? "automatic" : "need your approval"}</p>
            <p className="text-[0.8rem] leading-snug text-text-secondary">
              {automatic ? "She applies a pause herself (24 hours at most, once per 30 days per account) and you can lift it." : "She proposes a pause and nothing happens until you approve."}
            </p>
            {switching ? (
              <ConfirmPanel
                question={automatic ? "Go back to needing your approval?" : "Let Synthia pause chat on her own?"}
                detail={automatic ? "New pauses will wait for you." : "She will still be limited to 24 hours, once per 30 days per account, and only after a warning was ignored. You can lift any pause."}
                busy={busy}
                error={switchError}
                onConfirm={() => void switchAuthority()}
                onCancel={() => {
                  setSwitching(false);
                  setSwitchError(null);
                }}
              />
            ) : (
              <SmallButton onClick={() => setSwitching(true)}>{automatic ? "Require my approval again" : "Let her do it automatically"}</SmallButton>
            )}
          </Card>
        )}
        <Muted>Only you can change these. Synthia has no way to change her own permissions.</Muted>
      </Block>
    </div>
  );
}
