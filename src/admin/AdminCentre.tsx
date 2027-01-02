import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { AdminTabs } from "./AdminTabs";
import { adminRepository, type AdminData } from "./admin.repository";
import { escalationStatusLabel, formatWhen, isRecent, reference, sortCases } from "./adminText";
import { ActivityView } from "./ActivityView";
import { CaseCard, EscalationsView } from "./EscalationsView";
import { CharactersView } from "./CharactersView";
import { HqView } from "./HqView";
import { ReportsView } from "./ReportsView";
import { Block, Card, Chip, Heading, Muted, SmallButton } from "./adminUi";
import { ProposalCard } from "./safetyUi";
import { effectiveSafetyStatus } from "./adminText";
import { useIsPlatformAdmin } from "./useIsPlatformAdmin";

type Tab = "overview" | "cases" | "reports" | "characters" | "synthia" | "hq";

/** Synthia's Admin Centre. Only platform administrators get past the first check, and the database enforces it again. */
export function AdminCentre() {
  const { user } = useAuth();
  const access = useIsPlatformAdmin(user?.id);

  if (access === "checking") return <p className="text-body text-text-secondary">Checking your access...</p>;
  if (access === "no") {
    return (
      <div className="flex flex-col gap-1.5 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-4">
        <p className="text-body font-semibold text-text-primary">Not available</p>
        <p className="text-[0.9rem] text-text-secondary">This area is only for the platform administrator.</p>
      </div>
    );
  }
  return <AdminBody />;
}

function AdminBody() {
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<AdminData | null>(null);
  const [failed, setFailed] = useState(false);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);

  const load = useCallback(async (): Promise<AdminData | null> => {
    try {
      const fresh = await adminRepository.loadAll();
      setData(fresh);
      setFailed(false);
      return fresh;
    } catch {
      setFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCase(id: string) {
    setCaseId(id);
    setTab("cases");
  }

  if (failed && !data) {
    return (
      <div className="flex flex-col gap-3">
        <Muted>Could not load the Admin Centre. Check your connection and try again.</Muted>
        <SmallButton tone="accent" onClick={() => void load()}>
          Try again
        </SmallButton>
      </div>
    );
  }
  if (!data) return <p className="text-body text-text-secondary">Loading...</p>;

  const waiting = data.escalations.filter((e) => e.status === "open").length;
  const approvals = data.safety.filter((a) => effectiveSafetyStatus(a) === "proposed").length;

  return (
    <div className="flex flex-col gap-4">
      <AdminTabs
        label="Admin Centre sections"
        value={tab}
        onChange={(next) => {
          setTab(next);
          setCaseId(null);
          setReportId(null);
        }}
        options={[
          { value: "overview", label: "Overview" },
          { value: "cases", label: "Cases", badge: waiting },
          { value: "reports", label: "Reports" },
          { value: "characters", label: "Characters" },
          { value: "synthia", label: "Synthia", badge: approvals },
          { value: "hq", label: "HQ" },
        ]}
      />
      {failed && <Muted>The latest refresh failed. You are looking at the last data that loaded.</Muted>}
      {tab === "overview" && (
        <Overview
          data={data}
          onOpenCase={openCase}
          onOpenReports={() => {
            setReportId(null);
            setTab("reports");
          }}
          onOpenCases={() => {
            setCaseId(null);
            setTab("cases");
          }}
          onChanged={load}
        />
      )}
      {tab === "cases" && <EscalationsView data={data} selectedId={caseId} onSelect={setCaseId} onChanged={load} />}
      {tab === "reports" && <ReportsView data={data} selectedId={reportId} onSelect={setReportId} onChanged={load} />}
      {tab === "characters" && <CharactersView />}
      {tab === "synthia" && <ActivityView data={data} onOpenCase={openCase} onChanged={load} />}
      {tab === "hq" && (
        <HqView
          navigation={{
            caseIds: data.escalations.map((e) => e.id),
            reportIds: data.reports.map((r) => r.id),
            onOpenCase: openCase,
            onOpenReport: (id) => {
              setReportId(id);
              setTab("reports");
            },
            onOpenCharacters: () => setTab("characters"),
          }}
        />
      )}
    </div>
  );
}

function Tile({ value, label, hint, tone, onClick }: { value: number; label: string; hint?: string; tone?: "coral"; onClick?: () => void }) {
  return (
    <Card onClick={onClick}>
      <p className={`text-[1.6rem] font-semibold leading-none ${tone === "coral" && value > 0 ? "text-coral" : "text-text-primary"}`}>{value}</p>
      <p className="text-[0.82rem] font-medium text-text-primary">{label}</p>
      {hint && <p className="text-[0.72rem] text-text-tertiary">{hint}</p>}
    </Card>
  );
}

function Overview({
  data,
  onOpenCase,
  onOpenCases,
  onOpenReports,
  onChanged,
}: {
  data: AdminData;
  onChanged: () => Promise<AdminData | null>;
  onOpenCase: (id: string) => void;
  onOpenCases: () => void;
  onOpenReports: () => void;
}) {
  const stats = useMemo(() => {
    const open = data.escalations.filter((e) => e.status === "open");
    return {
      open,
      urgent: open.filter((e) => e.priority === "urgent").length,
      newReports: data.reports.filter((r) => r.status === "received").length,
      inReview: data.reports.filter((r) => r.status === "under_review").length,
      resolvedRecently: data.escalations.filter((e) => e.status !== "open" && isRecent(e.decidedAt, 7)).length,
      decisions: data.escalations
        .filter((e) => e.status !== "open" && e.decidedAt)
        .sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""))
        .slice(0, 5),
    };
  }, [data]);
  const needsYou = sortCases(stats.open).slice(0, 5);
  const proposals = data.safety.filter((a) => effectiveSafetyStatus(a) === "proposed").slice(0, 5);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-2">
        <Tile value={stats.open.length} label="Cases waiting" onClick={onOpenCases} />
        <Tile value={stats.urgent} label="Urgent" tone="coral" onClick={onOpenCases} />
        <Tile value={stats.newReports} label="Reports to review" hint={stats.inReview > 0 ? `${stats.inReview} already under review` : undefined} onClick={onOpenReports} />
        <Tile value={stats.resolvedRecently} label="Decided, last 7 days" />
      </div>

      <Block title="Needs you">
        {needsYou.length === 0 && proposals.length === 0 ? (
          <Muted>Nothing is waiting for you. Synthia is handling the rest.</Muted>
        ) : (
          <div className="flex flex-col gap-2">
            {proposals.map((action) => (
              <ProposalCard key={action.id} action={action} data={data} onChanged={onChanged} />
            ))}
            {needsYou.map((item) => (
              <CaseCard key={item.id} item={item} onOpen={() => onOpenCase(item.id)} />
            ))}
          </div>
        )}
      </Block>

      <section className="flex flex-col gap-1.5">
        <Heading>Recent decisions</Heading>
        {stats.decisions.length === 0 ? (
          <Muted>No decisions have been made yet.</Muted>
        ) : (
          <div className="flex flex-col gap-2">
            {stats.decisions.map((item) => (
              <Card key={item.id} onClick={() => onOpenCase(item.id)}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone="good">{escalationStatusLabel(item.status)}</Chip>
                  <span className="ms-auto text-[0.72rem] text-text-tertiary">{formatWhen(item.decidedAt)}</span>
                </div>
                <p className="line-clamp-2 text-[0.9rem] leading-snug text-text-primary">{item.summary}</p>
                {item.decisionNote && <p className="line-clamp-2 text-[0.8rem] text-text-secondary">Your note: {item.decisionNote}</p>}
                <p className="text-[0.72rem] text-text-tertiary">Case {reference(item.id)}</p>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
