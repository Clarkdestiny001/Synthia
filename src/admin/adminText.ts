import type { ActionOutcome, CapabilityLevel, Escalation, EscalationStatus, Priority, ReportStatus, SynthiaAction } from "./admin.repository";

/** The Admin Centre is for the platform owner only, so its words are plain English and are not translated. */

export const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function priorityLabel(priority: Priority): string {
  const labels: Record<Priority, string> = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" };
  return labels[priority] ?? priority;
}

export function escalationStatusLabel(status: EscalationStatus): string {
  const labels: Record<EscalationStatus, string> = {
    open: "Waiting for you",
    approved: "Approved",
    rejected: "Rejected",
    resolved: "Resolved",
    dismissed: "Dismissed",
  };
  return labels[status] ?? status;
}

export function reportStatusLabel(status: ReportStatus): string {
  const labels: Record<ReportStatus, string> = { received: "New", under_review: "Under review", resolved: "Resolved", dismissed: "Dismissed" };
  return labels[status] ?? status;
}

export function categoryLabel(category: string): string {
  const labels: Record<string, string> = {
    inappropriate: "Inappropriate",
    harassment: "Harassment",
    unsafe: "Unsafe",
    impersonation: "Impersonation",
    other: "Other",
  };
  return labels[category] ?? category;
}

/** Same short reference the person sees on their own report. */
export function reference(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function formatWhen(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function isRecent(iso: string | null, days: number): boolean {
  if (!iso) return false;
  const time = new Date(iso).getTime();
  return !Number.isNaN(time) && Date.now() - time <= days * 24 * 60 * 60 * 1000;
}

/**
 * Who did it matters here. "performed" by Synthia means it really happened. The others mean it did not:
 * she only asked for approval, only asked the person to confirm, refused, or failed.
 */
export const OUTCOME_LABEL: Record<ActionOutcome, string> = {
  performed: "Done",
  needs_confirmation: "Not done: waiting for the user to confirm",
  needs_approval: "Not done: recommended, needs your approval",
  refused: "Refused by Synthia",
  failed: "Tried and failed",
};

export function isOwnerAction(key: string): boolean {
  return key.startsWith("owner_");
}

/** Who carried the action out, so a real action is never confused with a recommendation. */
export function actorLabel(action: SynthiaAction): string {
  if (isOwnerAction(action.key)) return "You";
  return "Synthia";
}

export function actionName(key: string): string {
  const names: Record<string, string> = {
    receive_reports: "Received a report",
    check_report_status: "Checked the status of a report",
    escalate_to_owner: "Escalated a case to you",
    confidential_probe: "Refused to share confidential information",
    confidential_probe_flagged: "Flagged repeated attempts to get confidential information",
    owner_decision: "Decision on a case",
    owner_report_status: "Report status changed",
    delete_user_content: "Delete user content",
    restrict_character: "Restrict a character",
    ban_account: "Ban an account",
    change_platform_policy: "Change a platform policy",
    read_other_users_data: "Read another person's data",
    grant_permissions: "Grant permissions",
  };
  return names[key] ?? key.replace(/_/g, " ");
}

/** A short line from the recorded details. Only fields that are safe to show. */
export function actionDetail(action: SynthiaAction): string {
  const d = action.details;
  const parts: string[] = [];
  if (typeof d.excerpt === "string" && d.excerpt) parts.push(`Message: "${d.excerpt.slice(0, 200)}"`);
  if (typeof d.category === "string" && d.category) parts.push(`Type: ${d.category.replace(/_/g, " ")}`);
  if (typeof d.attempts_7d === "number") parts.push(`${d.attempts_7d} attempts in 7 days`);
  if (typeof d.messages === "number") parts.push(`${d.messages} messages attached`);
  if (typeof d.priority === "string") parts.push(`Priority: ${d.priority}`);
  if (typeof d.decision === "string") parts.push(`Decision: ${d.decision}`);
  if (typeof d.status === "string") parts.push(`New status: ${d.status.replace(/_/g, " ")}`);
  return parts.join(" · ");
}

export function levelLabel(level: CapabilityLevel): string {
  const labels: Record<CapabilityLevel, string> = {
    independent: "Can do alone",
    user_confirm: "Needs the user to confirm",
    owner_approval: "Needs your approval",
    unavailable: "Never allowed",
  };
  return labels[level] ?? level;
}

export const DECISIONS = [
  { value: "approved", label: "Approve", past: "Approved" },
  { value: "rejected", label: "Reject", past: "Rejected" },
  { value: "resolved", label: "Resolve", past: "Resolved" },
  { value: "dismissed", label: "Dismiss", past: "Dismissed" },
] as const;

/** Open cases first, most urgent first, then newest. */
export function sortCases(list: Escalation[]): Escalation[] {
  return [...list].sort((a, b) => {
    if ((a.status === "open") !== (b.status === "open")) return a.status === "open" ? -1 : 1;
    if (a.status === "open") {
      const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (byPriority !== 0) return byPriority;
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

