import { useMemo, useState } from "react";
import { Segmented } from "../screens/profile/ui";
import { adminErrorText, adminRepository, type AdminData, type AdminReport, type ReportStatus } from "./admin.repository";
import { categoryLabel, formatWhen, reference, reportStatusLabel } from "./adminText";
import { EvidenceList } from "./EvidenceList";
import { InvestigationBlock, SafetyBlock } from "./safetyUi";
import { BackLink, Block, Card, Chip, ConfirmPanel, Muted, SmallButton } from "./adminUi";

type Filter = "review" | "closed" | "all";

function statusTone(status: ReportStatus): "accent" | "good" | "neutral" {
  if (status === "received") return "accent";
  if (status === "under_review") return "neutral";
  return "good";
}

export function ReportsView({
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
  const [filter, setFilter] = useState<Filter>("review");
  const selected = selectedId ? data.reports.find((r) => r.id === selectedId) ?? null : null;
  const shown = useMemo(
    () =>
      data.reports.filter((r) =>
        filter === "all" ? true : filter === "review" ? r.status === "received" || r.status === "under_review" : r.status === "resolved" || r.status === "dismissed"
      ),
    [data.reports, filter]
  );

  if (selected) return <ReportDetail report={selected} data={data} onBack={() => onSelect(null)} onChanged={onChanged} />;

  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Show reports"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "review", label: "To review" },
          { value: "closed", label: "Closed" },
          { value: "all", label: "All" },
        ]}
      />
      {shown.length === 0 ? (
        <Muted>{filter === "review" ? "No reports are waiting for review." : "No reports to show here."}</Muted>
      ) : (
        <div className="flex flex-col gap-2">
          {shown.map((report) => (
            <Card key={report.id} onClick={() => onSelect(report.id)}>
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip tone="accent">{categoryLabel(report.category)}</Chip>
                <Chip tone={statusTone(report.status)}>{reportStatusLabel(report.status)}</Chip>
                <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(report.createdAt)}</span>
              </div>
              <p className="text-[0.92rem] font-medium text-text-primary">{report.characterName || "Unknown character"}</p>
              <p className="text-[0.72rem] text-text-tertiary">
                Report {reference(report.id)} · {report.evidenceCount} {report.evidenceCount === 1 ? "message" : "messages"}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

const STATUS_BUTTONS: { value: ReportStatus; label: string }[] = [
  { value: "under_review", label: "Mark under review" },
  { value: "resolved", label: "Mark resolved" },
  { value: "dismissed", label: "Dismiss" },
];

function ReportDetail({ report, data, onBack, onChanged }: { report: AdminReport; data: AdminData; onBack: () => void; onChanged: () => Promise<AdminData | null> }) {
  const investigation = data.investigations.find((i) => i.reportId === report.id) ?? null;
  const [pending, setPending] = useState<ReportStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      await adminRepository.setReportStatus(report.id, pending);
      const fresh = await onChanged();
      const after = fresh?.reports.find((r) => r.id === report.id);
      if (!after || after.status !== pending) setError("The status was not saved. Please try again.");
      else setPending(null);
    } catch (failure) {
      setError(adminErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const options = STATUS_BUTTONS.filter((option) => option.value !== report.status);
  const chosen = STATUS_BUTTONS.find((option) => option.value === pending);

  return (
    <div className="flex flex-col gap-4">
      <BackLink label="All reports" onClick={onBack} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip tone="accent">{categoryLabel(report.category)}</Chip>
        <Chip tone={statusTone(report.status)}>{reportStatusLabel(report.status)}</Chip>
        <span className="ms-auto text-[0.75rem] text-text-tertiary">
          Report {reference(report.id)} · {formatWhen(report.createdAt)}
        </span>
      </div>

      <Block title="Character reported">
        <Card>
          <p className="text-[0.95rem] font-semibold text-text-primary">{report.characterName || "Unknown character"}</p>
        </Card>
      </Block>

      <Block title="Reason given">
        <Card>
          <p className="whitespace-pre-wrap break-words text-[0.9rem] leading-snug text-text-primary">{report.reason || "The reporter did not write a reason."}</p>
        </Card>
      </Block>

      <Block title={`Evidence (${report.evidenceCount})`}>
        <EvidenceList messages={report.evidence} characterName={report.characterName} />
      </Block>

      <InvestigationBlock source={{ reportId: report.id }} investigation={investigation} onChanged={onChanged} />
      <SafetyBlock subjectUserId={investigation?.subjectUserId ?? null} investigationId={investigation?.id ?? null} data={data} onChanged={onChanged} />

      <Block title="Report status">
        {pending && chosen ? (
          <ConfirmPanel
            question={`${chosen.label}?`}
            detail="The person who sent the report will see the new status under My reports."
            busy={busy}
            error={error}
            onConfirm={() => void confirm()}
            onCancel={() => {
              setPending(null);
              setError(null);
            }}
          />
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {options.map((option) => (
                <SmallButton key={option.value} onClick={() => setPending(option.value)}>
                  {option.label}
                </SmallButton>
              ))}
            </div>
            {error && (
              <p role="alert" className="px-1 text-[0.85rem] text-coral">
                {error}
              </p>
            )}
          </div>
        )}
      </Block>
    </div>
  );
}
