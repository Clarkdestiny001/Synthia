import { useEffect, useMemo, useState } from "react";
import { Segmented } from "../screens/profile/ui";
import { adminErrorText, adminRepository, type AdminData, type Decision, type Escalation, type SynthiaAction } from "./admin.repository";
import { DECISIONS, categoryLabel, escalationStatusLabel, formatWhen, priorityLabel, reference, reportStatusLabel, sortCases } from "./adminText";
import { ActionList } from "./ActionList";
import { EvidenceList } from "./EvidenceList";
import { InvestigationBlock, SafetyBlock } from "./safetyUi";
import { BackLink, Block, Card, Chip, ConfirmPanel, Muted, SmallButton } from "./adminUi";

type Filter = "open" | "decided" | "all";

export function priorityTone(priority: Escalation["priority"]): "coral" | "accent" | "neutral" {
  if (priority === "urgent") return "coral";
  if (priority === "high") return "accent";
  return "neutral";
}

export function CaseCard({ item, onOpen }: { item: Escalation; onOpen: () => void }) {
  return (
    <Card onClick={onOpen}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone={priorityTone(item.priority)}>{priorityLabel(item.priority)}</Chip>
        <Chip tone={item.status === "open" ? "accent" : "good"}>{escalationStatusLabel(item.status)}</Chip>
        <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(item.createdAt)}</span>
      </div>
      <p className="line-clamp-2 text-[0.92rem] font-medium leading-snug text-text-primary">{item.summary}</p>
      <p className="text-[0.72rem] text-text-tertiary">Case {reference(item.id)}</p>
    </Card>
  );
}

export function EscalationsView({
  data,
  selectedId,
  onSelect,
  onChanged,
}: {
  data: AdminData;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChanged: () => Promise<AdminData | null>;
}) {
  const [filter, setFilter] = useState<Filter>("open");
  const selected = selectedId ? data.escalations.find((item) => item.id === selectedId) ?? null : null;

  const shown = useMemo(() => {
    const base = data.escalations.filter((item) => (filter === "all" ? true : filter === "open" ? item.status === "open" : item.status !== "open"));
    return sortCases(base);
  }, [data.escalations, filter]);

  if (selected) return <CaseDetail item={selected} data={data} onBack={() => onSelect(null)} onChanged={onChanged} />;

  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Show cases"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "open", label: "Waiting" },
          { value: "decided", label: "Decided" },
          { value: "all", label: "All" },
        ]}
      />
      {shown.length === 0 ? (
        <Muted>{filter === "open" ? "Nothing is waiting for you." : "No cases to show here."}</Muted>
      ) : (
        <div className="flex flex-col gap-2">
          {shown.map((item) => (
            <CaseCard key={item.id} item={item} onOpen={() => onSelect(item.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function CaseDetail({ item, data, onBack, onChanged }: { item: Escalation; data: AdminData; onBack: () => void; onChanged: () => Promise<AdminData | null> }) {
  const report = item.reportId ? data.reports.find((r) => r.id === item.reportId) ?? null : null;
  const investigation = data.investigations.find((i) => i.escalationId === item.id || (item.reportId !== null && i.reportId === item.reportId)) ?? null;
  const [actions, setActions] = useState<SynthiaAction[] | null>(null);
  const [actionsFailed, setActionsFailed] = useState(false);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<Decision | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setActions(null);
    setActionsFailed(false);
    adminRepository
      .actionsForCase(item)
      .then((list) => !cancelled && setActions(list))
      .catch(() => !cancelled && setActionsFailed(true));
    return () => {
      cancelled = true;
    };
  }, [item.id, item.status]);

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      await adminRepository.decideEscalation(item.id, pending, note);
      const fresh = await onChanged();
      const after = fresh?.escalations.find((e) => e.id === item.id);
      // The database function does not complain about an unknown case, so check that the decision really landed.
      if (!after || after.status !== pending) {
        setError("The decision was not saved. Please try again.");
      } else {
        setPending(null);
        setNote("");
      }
    } catch (failure) {
      setError(adminErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const decision = DECISIONS.find((d) => d.value === pending);
  const decided = item.status !== "open";

  return (
    <div className="flex flex-col gap-4">
      <BackLink label="All cases" onClick={onBack} />

      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone={priorityTone(item.priority)}>{priorityLabel(item.priority)}</Chip>
        <Chip tone={decided ? "good" : "accent"}>{escalationStatusLabel(item.status)}</Chip>
        <span className="ms-auto text-[0.75rem] text-text-tertiary">
          Case {reference(item.id)} · {formatWhen(item.createdAt)}
        </span>
      </div>

      <Block title="What happened (Synthia's summary)">
        <Card>
          <p className="whitespace-pre-wrap break-words text-[0.92rem] leading-snug text-text-primary">{item.summary}</p>
        </Card>
      </Block>

      <Block title="Why Synthia sent it to you">
        <Card>
          <p className="whitespace-pre-wrap break-words text-[0.9rem] leading-snug text-text-primary">{item.reason || "No reason was recorded."}</p>
        </Card>
      </Block>

      <Block title="Synthia recommends (not done yet)">
        <Card>
          <p className="whitespace-pre-wrap break-words text-[0.9rem] leading-snug text-text-primary">{item.recommendedAction || "No recommendation was recorded."}</p>
        </Card>
      </Block>

      <Block title="Related report">
        {report ? (
          <div className="flex flex-col gap-2">
            <Card>
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip tone="accent">{categoryLabel(report.category)}</Chip>
                <Chip>{reportStatusLabel(report.status)}</Chip>
                <span className="ms-auto text-[0.72rem] text-text-tertiary">Report {reference(report.id)}</span>
              </div>
              <p className="text-[0.88rem] text-text-secondary">Character: {report.characterName || "Unknown"}</p>
              <p className="whitespace-pre-wrap break-words text-[0.9rem] leading-snug text-text-primary">{report.reason || "The reporter did not write a reason."}</p>
            </Card>
            <EvidenceList messages={report.evidence} characterName={report.characterName} />
          </div>
        ) : (
          <Muted>{item.reportId ? "The attached report could not be found." : "No report is attached to this case. It was raised from Synthia's own chat."}</Muted>
        )}
      </Block>

      <InvestigationBlock source={item.reportId ? { reportId: item.reportId } : { escalationId: item.id }} investigation={investigation} onChanged={onChanged} />
      <SafetyBlock subjectUserId={investigation?.subjectUserId ?? null} investigationId={investigation?.id ?? null} data={data} onChanged={onChanged} />

      <Block title="What Synthia recorded about this person">
        {actionsFailed ? (
          <Muted>Could not load the activity.</Muted>
        ) : actions === null ? (
          <Muted>Loading...</Muted>
        ) : (
          <ActionList actions={actions} empty="Nothing was recorded for this case." />
        )}
      </Block>

      <Block title="Your decision">
        {decided ? (
          <Card>
            <p className="text-[0.95rem] font-semibold text-text-primary">{escalationStatusLabel(item.status)}</p>
            <p className="text-[0.78rem] text-text-tertiary">{formatWhen(item.decidedAt)}</p>
            <p className="whitespace-pre-wrap break-words text-[0.88rem] text-text-secondary">{item.decisionNote ? item.decisionNote : "No note was added."}</p>
          </Card>
        ) : (
          <div className="flex flex-col gap-2.5">
            <label htmlFor="decision-note" className="px-1 text-[0.75rem] font-semibold text-text-tertiary">
              Note (optional, kept with the decision)
            </label>
            <textarea
              id="decision-note"
              value={note}
              maxLength={1000}
              rows={3}
              onChange={(event) => setNote(event.target.value)}
              className="w-full resize-none rounded-xl bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] px-4 py-3 text-[0.92rem] text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
            {pending && decision ? (
              <ConfirmPanel
                question={`${decision.label} this case?`}
                detail={note.trim() ? `Your note: ${note.trim()}` : "No note will be saved."}
                busy={busy}
                error={error}
                onConfirm={() => void confirm()}
                onCancel={() => {
                  setPending(null);
                  setError(null);
                }}
              />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {DECISIONS.map((option) => (
                  <SmallButton key={option.value} tone={option.value === "approved" ? "accent" : option.value === "rejected" ? "coral" : "neutral"} onClick={() => setPending(option.value)}>
                    {option.label}
                  </SmallButton>
                ))}
              </div>
            )}
            <Muted>Your decision is recorded on this case. It does not warn, pause, ban or delete anything by itself. Use the buttons above for that.</Muted>
          </div>
        )}
      </Block>
    </div>
  );
}
