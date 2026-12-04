import { useEffect, useState } from "react";
import { STATUS_LABEL, REPORT_CATEGORIES, reportReference, reportRepository, type MyReport } from "../reports/report.repository";

/** Profile, Support, My reports. Shows the person's own reports and their status. */
export function MyReportsPage() {
  const [reports, setReports] = useState<MyReport[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    reportRepository
      .listMine()
      .then((list) => !cancelled && setReports(list))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) return <p className="text-body text-text-secondary">Couldn't load your reports. Go back and try again.</p>;
  if (!reports) return <p className="text-body text-text-secondary">Loading...</p>;
  if (reports.length === 0) {
    return <p className="text-body text-text-secondary">You haven't sent any reports. If an avatar crosses a line, use Report in its chat menu.</p>;
  }

  return (
    <div className="flex flex-col gap-2.5">
      {reports.map((report) => (
        <div key={report.id} className="flex flex-col gap-1 rounded-[1.25rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 py-3">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-body font-semibold text-text-primary">{report.characterName}</p>
            <span className="rounded-full bg-[var(--glass-1-bg)] px-2.5 py-0.5 text-[0.75rem] font-semibold text-text-secondary">
              {STATUS_LABEL[report.status]}
            </span>
          </div>
          <p className="text-caption text-text-secondary">
            {REPORT_CATEGORIES.find((item) => item.value === report.category)?.label}, {report.evidenceCount} message
            {report.evidenceCount === 1 ? "" : "s"}
          </p>
          <p className="text-[0.75rem] text-text-tertiary">
            Ref {reportReference(report.id)} · {new Date(report.createdAt).toLocaleDateString()}
          </p>
        </div>
      ))}
      <p className="px-1 pt-1 text-[0.75rem] text-text-tertiary">"Received" means it is saved. It is not a promise of a review or an outcome.</p>
    </div>
  );
}
