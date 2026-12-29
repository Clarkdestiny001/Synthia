import { useEffect } from "react";
import { useAuth } from "../auth/AuthProvider";
import { useT } from "../i18n";
import { acknowledgeNotice, refreshSafety, resetSafety, useSafetyStatus } from "./safetyStore";

function formatUntil(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Keeps the safety status fresh and shows one warning or notice at a time until the person has read it. */
export function SafetyNotice() {
  const { user } = useAuth();
  const { t } = useT();
  const status = useSafetyStatus();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      resetSafety();
      return;
    }
    void refreshSafety();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshSafety();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => void refreshSafety(), 5 * 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [userId]);

  const notice = status.notices[0];
  if (!userId || !notice) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(5,6,30,0.7)] p-5" role="presentation">
      <div role="alertdialog" aria-modal="true" aria-label={notice.kind === "warning" ? t("safety.warning.title") : t("safety.notice.title")} className="flex w-full max-w-sm flex-col gap-3 rounded-3xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-5 shadow-xl">
        <p className="text-[1.05rem] font-semibold text-text-primary">{notice.kind === "warning" ? t("safety.warning.title") : t("safety.notice.title")}</p>
        <p className="whitespace-pre-wrap break-words text-body leading-snug text-text-secondary">{notice.reason}</p>
        <button type="button" onClick={() => void acknowledgeNotice(notice.id)} className="min-h-[2.75rem] rounded-full bg-accent-strong px-4 text-[0.95rem] font-semibold text-white active:scale-[0.98]">
          {t("safety.ack")}
        </button>
      </div>
    </div>
  );
}

/** Shown above the message box while chat is paused. */
export function RestrictionBanner() {
  const { t } = useT();
  const { restricted, restriction } = useSafetyStatus();
  if (!restricted || !restriction) return null;
  const until = formatUntil(restriction.endsAt);
  return (
    <div role="status" className="mx-3 mb-2 flex flex-col gap-1 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3.5 py-3">
      <p className="text-body font-semibold text-text-primary">{t("safety.restricted.title")}</p>
      {until && <p className="text-[0.88rem] text-text-secondary">{t("safety.restricted.until", { time: until })}</p>}
      {restriction.reason && <p className="whitespace-pre-wrap break-words text-[0.85rem] text-text-secondary">{t("safety.reason", { reason: restriction.reason })}</p>}
      <p className="text-[0.8rem] text-text-tertiary">{t("safety.restricted.help")}</p>
    </div>
  );
}
