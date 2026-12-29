import type { ActionOutcome, CapabilityLevel, Escalation, EscalationStatus, Priority, ReportStatus, SafetyAction, SafetyKind, SynthiaAction } from "./admin.repository";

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

export function isOwnerAction(action: Pick<SynthiaAction, "key" | "details">): boolean {
  if (action.key.startsWith("owner_")) return true;
  // Safety actions record who acted. "synthia" means the automatic process, anything else is a person with admin rights.
  const actor = action.details?.actor;
  return typeof actor === "string" && actor !== "synthia";
}

/** Who carried the action out, so a real action is never confused with a recommendation. */
export function actorLabel(action: SynthiaAction): string {
  return isOwnerAction(action) ? "You" : "Synthia";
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
    owner_refresh_investigation: "Investigation refreshed",
    owner_set_capability: "Synthia's authority changed",
    safety_warning_issued: "Warning sent",
    safety_notice_recorded: "Safety notice recorded",
    safety_restriction_proposed: "Proposed pausing chat",
    safety_restriction_applied: "Chat paused",
    safety_restriction_declined: "Declined a proposed chat pause",
    safety_restriction_lifted: "Chat pause lifted",
    safety_restriction_expired: "Chat pause ended (time was up)",
    safety_action_refused: "Did not act (limit or capability)",
    issue_warning: "Warn a user",
    record_safety_notice: "Record a safety notice",
    apply_temp_restriction: "Pause chat for up to 24 hours",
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
  if (typeof d.subject_user === "string" && d.subject_user) parts.push(`Account ${reference(d.subject_user)}`);
  if (typeof d.hours === "number") parts.push(`${d.hours} hours`);
  if (typeof d.why === "string") parts.push(`Why not: ${REFUSAL_WHY[d.why] ?? d.why.replace(/_/g, " ")}`);
  return parts.join(" · ");
}

const REFUSAL_WHY: Record<string, string> = {
  capability_off: "the capability is switched off",
  needs_approval: "this needs your approval",
  rate_limited: "a warning was already sent in the last 24 hours",
  already_open: "the account already has a pause open",
  monthly_limit: "this account already had a pause in the last 30 days",
};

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


/* ---------- Phase 2: investigations, warnings and chat pauses ---------- */

export const STEP_LABEL: Record<string, string> = {
  review_evidence: "Review the evidence yourself",
  warn: "Send a warning to the account owner",
  propose_restriction: "Pause chat on this account for up to 24 hours",
  admin_decision: "Your decision: this is beyond what Synthia may do alone",
  review_request: "Review the request and what it would remove",
};

export function stepLabel(step: string): string {
  return STEP_LABEL[step] ?? step.replace(/_/g, " ");
}

const FACT_LABELS: Record<string, string> = {
  request_source: "Request source",
  request_type: "Request type",
  characters_concerned: "Characters concerned",
  chats_on_these_characters: "Chats on those characters",
  reports_on_these_characters: "Reports on those characters",
  safety_incident: "Safety incident",
  confidential_probing_relevant: "Confidential information probing",
  report_category: "Report category",
  messages_attached: "Messages attached",
  reporter_wrote_reason: "Reporter wrote a reason",
  other_reports_same_character: "Other reports about this character",
  other_reports_same_character_30d: "Of those, in the last 30 days",
  other_reports_same_category: "Of those, same category",
  different_people_reporting_character: "Different people who reported it",
  reports_about_owners_other_characters: "Reports about the owner's other characters",
  account_known: "An account is behind it",
  earlier_warnings: "Earlier warnings on the account",
  earlier_restrictions: "Earlier chat pauses on the account",
  automatic_case: "Raised automatically",
  confidential_attempts_7d: "Attempts to get confidential information, 7 days",
  confidential_attempts_30d: "Attempts to get confidential information, 30 days",
  attempts_since_last_warning: "Attempts since the last warning",
};

export function factLabel(key: string): string {
  return FACT_LABELS[key] ?? key.replace(/_/g, " ");
}

const FACT_VALUE_LABELS: Record<string, Record<string, string>> = {
  request_source: { platform_owner: "Platform owner" },
  request_type: { character_deletion: "Administrative character deletion request", other_request: "Administrative request" },
};

/** Only the facts the database recorded and that have a plain label. Nothing else is shown as a fact. */
export function factLines(facts: Record<string, unknown>): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = [];
  for (const [key, label] of Object.entries(FACT_LABELS)) {
    if (!(key in facts)) continue;
    const raw = facts[key];
    let value: string | null = null;
    if (key === "confidential_probing_relevant" && raw === false) value = "Not applicable";
    else if (Array.isArray(raw)) {
      const names = raw.filter((item): item is string => typeof item === "string" && item !== "");
      value = names.length > 0 ? names.join(", ") : "None matched";
    } else if (typeof raw === "boolean") value = raw ? "Yes" : "No";
    else if (typeof raw === "number") value = String(raw);
    else if (typeof raw === "string") value = FACT_VALUE_LABELS[key]?.[raw] ?? (key === "report_category" ? categoryLabel(raw) : raw);
    if (value !== null && value !== "") lines.push({ label, value });
  }
  return lines;
}

export function safetyKindLabel(kind: SafetyKind): string {
  const labels: Record<SafetyKind, string> = { warning: "Warning", notice: "Safety notice", restriction: "Chat pause" };
  return labels[kind] ?? kind;
}

export type EffectiveSafetyStatus = "sent" | "proposed" | "active" | "lifted" | "ended" | "declined";

/** A pause whose end time has passed counts as ended even if the database has not yet been swept. */
export function effectiveSafetyStatus(action: SafetyAction, now: number = Date.now()): EffectiveSafetyStatus {
  if (action.kind !== "restriction") return "sent";
  if (action.status === "proposed") return "proposed";
  if (action.status === "declined") return "declined";
  if (action.status === "lifted") return "lifted";
  if (action.status === "expired") return "ended";
  const end = action.endsAt ? new Date(action.endsAt).getTime() : 0;
  return end > now ? "active" : "ended";
}

export function safetyStatusLabel(action: SafetyAction, now: number = Date.now()): string {
  const status = effectiveSafetyStatus(action, now);
  if (status === "sent") return action.acknowledgedAt ? "Sent and read" : "Sent, not read yet";
  if (status === "proposed") return "Waiting for your approval";
  if (status === "active") return `Active until ${formatWhen(action.endsAt)}`;
  if (status === "lifted") return "Lifted early";
  if (status === "declined") return "Declined";
  return "Ended, time was up";
}

export function safetyByLabel(action: SafetyAction): string {
  return action.createdByKind === "admin" ? "You" : "Synthia";
}

export function openRestriction(list: SafetyAction[], userId: string, now: number = Date.now()): SafetyAction | null {
  return (
    list.find((a) => {
      if (a.userId !== userId || a.kind !== "restriction") return false;
      const status = effectiveSafetyStatus(a, now);
      return status === "active" || status === "proposed";
    }) ?? null
  );
}

export const HOUR_CHOICES = [
  { value: "24", label: "24 hours", hours: 24 },
  { value: "72", label: "3 days", hours: 72 },
  { value: "168", label: "7 days", hours: 168 },
] as const;
