import { supabase } from "../lib/supabase";

/**
 * Everything the Admin Centre reads or does goes through the database's own checks.
 * Reading uses the admin only policies on escalations, reports and the action log.
 * Deciding uses the existing function admin_decide_escalation.
 * Nothing here is trusted on its own: a person who is not an administrator gets nothing back from the database.
 */

export type Priority = "low" | "normal" | "high" | "urgent";
export type EscalationStatus = "open" | "approved" | "rejected" | "resolved" | "dismissed";
export type Decision = Exclude<EscalationStatus, "open">;
export type ReportStatus = "received" | "under_review" | "resolved" | "dismissed";
export type ActionOutcome = "performed" | "needs_confirmation" | "needs_approval" | "refused" | "failed";
export type CapabilityLevel = "independent" | "user_confirm" | "owner_approval" | "unavailable";

export interface Escalation {
  id: string;
  createdBy: string;
  sessionId: string | null;
  reportId: string | null;
  summary: string;
  reason: string;
  priority: Priority;
  recommendedAction: string;
  status: EscalationStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export interface EvidenceMessage {
  role: string;
  content: string;
  createdAt: string | null;
}

export interface AdminReport {
  id: string;
  reporterId: string;
  sessionId: string | null;
  characterId: string | null;
  characterName: string;
  category: string;
  reason: string;
  status: ReportStatus;
  evidence: EvidenceMessage[];
  evidenceCount: number;
  createdAt: string;
}

export interface SynthiaAction {
  id: string;
  userId: string | null;
  key: string;
  outcome: ActionOutcome;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface Capability {
  key: string;
  label: string;
  description: string;
  level: CapabilityLevel;
  implemented: boolean;
  enabled: boolean;
}

export type SafetyKind = "warning" | "notice" | "restriction";
export type SafetyStatus = "issued" | "proposed" | "active" | "lifted" | "expired" | "declined";

/** A warning, a safety notice or a temporary chat pause on one account. */
export interface SafetyAction {
  id: string;
  userId: string;
  kind: SafetyKind;
  status: SafetyStatus;
  /** The words the person sees. */
  reason: string;
  durationHours: number | null;
  startsAt: string | null;
  endsAt: string | null;
  createdByKind: "synthia" | "admin";
  investigationId: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  liftedAt: string | null;
  liftReason: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface InvestigationNote {
  key: string;
  text: string;
}

export interface InvestigationEvidence {
  ref: string;
  role: string;
  at: string | null;
  excerpt: string;
  category: string | null;
}

/**
 * Synthia's write up of a case. Facts are counts read from records. Observations are pattern findings.
 * The recommendation is a rule result. They are kept apart on purpose.
 */
export interface Investigation {
  id: string;
  reportId: string | null;
  escalationId: string | null;
  subjectUserId: string | null;
  subjectCharacterId: string | null;
  summary: string;
  facts: Record<string, unknown>;
  observations: InvestigationNote[];
  recommendation: { step: string; why: string; basis: string[] };
  evidence: InvestigationEvidence[];
  updatedAt: string;
}

export interface AdminData {
  escalations: Escalation[];
  reports: AdminReport[];
  actions: SynthiaAction[];
  capabilities: Capability[];
  safety: SafetyAction[];
  investigations: Investigation[];
}

const ESCALATION_COLUMNS =
  "id, created_by, session_id, report_id, summary, reason, priority, recommended_action, status, decided_by, decided_at, decision_note, created_at";
const REPORT_COLUMNS = "id, reporter_id, session_id, character_id, character_name, category, reason, status, evidence, evidence_count, created_at";
const ACTION_COLUMNS = "id, user_id, capability_key, outcome, details, created_at";
const SAFETY_COLUMNS =
  "id, user_id, kind, status, reason, duration_hours, starts_at, ends_at, created_by_kind, source_investigation_id, decision_note, decided_at, lifted_at, lift_reason, acknowledged_at, created_at";
const INVESTIGATION_COLUMNS =
  "id, report_id, escalation_id, subject_user_id, subject_character_id, summary, facts, observations, recommendation, evidence, updated_at";

type Row = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function mapEscalation(row: Row): Escalation {
  return {
    id: text(row.id),
    createdBy: text(row.created_by),
    sessionId: textOrNull(row.session_id),
    reportId: textOrNull(row.report_id),
    summary: text(row.summary),
    reason: text(row.reason),
    priority: text(row.priority) as Priority,
    recommendedAction: text(row.recommended_action),
    status: text(row.status) as EscalationStatus,
    decidedBy: textOrNull(row.decided_by),
    decidedAt: textOrNull(row.decided_at),
    decisionNote: textOrNull(row.decision_note),
    createdAt: text(row.created_at),
  };
}

function mapEvidence(value: unknown): EvidenceMessage[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const entry = (item ?? {}) as Row;
    return { role: text(entry.role), content: text(entry.content), createdAt: textOrNull(entry.created_at) };
  });
}

function mapReport(row: Row): AdminReport {
  return {
    id: text(row.id),
    reporterId: text(row.reporter_id),
    sessionId: textOrNull(row.session_id),
    characterId: textOrNull(row.character_id),
    characterName: text(row.character_name),
    category: text(row.category),
    reason: text(row.reason),
    status: text(row.status) as ReportStatus,
    evidence: mapEvidence(row.evidence),
    evidenceCount: typeof row.evidence_count === "number" ? row.evidence_count : 0,
    createdAt: text(row.created_at),
  };
}

function mapAction(row: Row): SynthiaAction {
  const details = row.details && typeof row.details === "object" && !Array.isArray(row.details) ? (row.details as Record<string, unknown>) : {};
  return {
    id: text(row.id),
    userId: textOrNull(row.user_id),
    key: text(row.capability_key),
    outcome: text(row.outcome) as ActionOutcome,
    details,
    createdAt: text(row.created_at),
  };
}

function mapCapability(row: Row): Capability {
  return {
    key: text(row.key),
    label: text(row.label),
    description: text(row.description),
    level: text(row.level) as CapabilityLevel,
    implemented: row.implemented === true,
    enabled: row.enabled === true,
  };
}

function mapSafety(row: Row): SafetyAction {
  return {
    id: text(row.id),
    userId: text(row.user_id),
    kind: text(row.kind) as SafetyKind,
    status: text(row.status) as SafetyStatus,
    reason: text(row.reason),
    durationHours: typeof row.duration_hours === "number" ? row.duration_hours : null,
    startsAt: textOrNull(row.starts_at),
    endsAt: textOrNull(row.ends_at),
    createdByKind: row.created_by_kind === "admin" ? "admin" : "synthia",
    investigationId: textOrNull(row.source_investigation_id),
    decisionNote: textOrNull(row.decision_note),
    decidedAt: textOrNull(row.decided_at),
    liftedAt: textOrNull(row.lifted_at),
    liftReason: textOrNull(row.lift_reason),
    acknowledgedAt: textOrNull(row.acknowledged_at),
    createdAt: text(row.created_at),
  };
}

function mapInvestigation(row: Row): Investigation {
  const facts = row.facts && typeof row.facts === "object" && !Array.isArray(row.facts) ? (row.facts as Record<string, unknown>) : {};
  const observations = Array.isArray(row.observations)
    ? row.observations.map((item) => ({ key: text((item as Row)?.key), text: text((item as Row)?.text) })).filter((o) => o.text !== "")
    : [];
  const rec = row.recommendation && typeof row.recommendation === "object" ? (row.recommendation as Row) : {};
  const evidence = Array.isArray(row.evidence)
    ? row.evidence.map((item) => {
        const e = (item ?? {}) as Row;
        return { ref: text(e.ref), role: text(e.role), at: textOrNull(e.at), excerpt: text(e.excerpt), category: textOrNull(e.category) };
      })
    : [];
  return {
    id: text(row.id),
    reportId: textOrNull(row.report_id),
    escalationId: textOrNull(row.escalation_id),
    subjectUserId: textOrNull(row.subject_user_id),
    subjectCharacterId: textOrNull(row.subject_character_id),
    summary: text(row.summary),
    facts,
    observations,
    recommendation: { step: text(rec.step) || "review_evidence", why: text(rec.why), basis: Array.isArray(rec.basis) ? rec.basis.map((b) => text(b)) : [] },
    evidence,
    updatedAt: text(row.updated_at),
  };
}

/** Why an admin call failed, in plain words. */
export function adminErrorText(error: unknown): string {
  const code = String((error as { code?: unknown })?.code ?? "");
  const message = String((error as { message?: unknown })?.message ?? "");
  if (code === "42501" || message.includes("not_allowed")) return "Your account is not an administrator, so the database refused this.";
  if (code === "PGRST202" || message.includes("Could not find the function")) {
    const name = /public\.([a-z_]+)/.exec(message)?.[1] ?? "a database function";
    return `This needs a database update that has not been applied yet (${name}).`;
  }
  if (message.includes("report_not_found")) return "That report no longer exists.";
  if (message.includes("already_restricted")) return "This account is already paused or has a pause waiting for approval.";
  if (message.includes("duplicate_action")) return "The same message was just sent to this person. Nothing was added.";
  if (message.includes("not_pending")) return "That proposal was already decided. Refresh and look again.";
  if (message.includes("not_active")) return "That pause is no longer active.";
  if (message.includes("cannot_target_admin")) return "Administrator accounts cannot be warned or paused.";
  if (message.includes("invalid_reason")) return "Write a message for the person (up to 1000 characters).";
  if (message.includes("invalid_duration")) return "Choose a length between 1 hour and 7 days.";
  if (message.includes("user_not_found")) return "That account no longer exists.";
  if (message.includes("source_not_found")) return "That case could not be found.";
  return "Something went wrong. Please try again.";
}

export const adminRepository = {
  /** Asks the database, never a flag stored in the app. */
  async isPlatformAdmin(): Promise<boolean> {
    const { data, error } = await supabase.rpc("is_platform_admin");
    if (error) throw error;
    return data === true;
  },

  async loadAll(): Promise<AdminData> {
    // Bring pause end times up to date first. If the function is not there the rest still loads.
    await supabase.rpc("admin_sweep_restrictions");
    const [escalations, reports, actions, capabilities, safety, investigations] = await Promise.all([
      supabase.from("escalations").select(ESCALATION_COLUMNS).order("created_at", { ascending: false }).limit(200),
      supabase.from("reports").select(REPORT_COLUMNS).order("created_at", { ascending: false }).limit(200),
      supabase.from("synthia_actions").select(ACTION_COLUMNS).order("created_at", { ascending: false }).limit(300),
      supabase.from("synthia_capabilities").select("key, label, description, level, implemented, enabled").order("key", { ascending: true }),
      supabase.from("safety_actions").select(SAFETY_COLUMNS).order("created_at", { ascending: false }).limit(300),
      supabase.from("synthia_investigations").select(INVESTIGATION_COLUMNS).order("updated_at", { ascending: false }).limit(300),
    ]);
    const failed = escalations.error ?? reports.error ?? actions.error ?? capabilities.error;
    if (failed) throw failed;
    return {
      escalations: (escalations.data ?? []).map((row) => mapEscalation(row as Row)),
      reports: (reports.data ?? []).map((row) => mapReport(row as Row)),
      actions: (actions.data ?? []).map((row) => mapAction(row as Row)),
      capabilities: (capabilities.data ?? []).map((row) => mapCapability(row as Row)),
      // The safety tables come from the Phase 2 migration. Without them Phase 1 still works, with empty lists here.
      safety: safety.error ? [] : (safety.data ?? []).map((row) => mapSafety(row as Row)),
      investigations: investigations.error ? [] : (investigations.data ?? []).map((row) => mapInvestigation(row as Row)),
    };
  },

  /** What Synthia recorded for the person behind a case, plus any decision logged against the case itself. */
  async actionsForCase(escalation: Escalation): Promise<SynthiaAction[]> {
    const { data, error } = await supabase
      .from("synthia_actions")
      .select(ACTION_COLUMNS)
      .or(`user_id.eq.${escalation.createdBy},details->>escalation_id.eq.${escalation.id}`)
      .order("created_at", { ascending: false })
      .limit(60);
    if (error) throw error;
    return (data ?? []).map((row) => mapAction(row as Row));
  },

  /** The existing secure function. It checks is_platform_admin() itself and logs the decision. */
  async decideEscalation(id: string, decision: Decision, note: string): Promise<void> {
    const { error } = await supabase.rpc("admin_decide_escalation", { p_id: id, p_decision: decision, p_note: note.trim() === "" ? null : note.trim() });
    if (error) throw error;
  },

  /** Needs the prepared migration 20261228100000_admin_report_status.sql. Until it is applied this fails with PGRST202. */
  async setReportStatus(id: string, status: ReportStatus): Promise<void> {
    const { error } = await supabase.rpc("admin_set_report_status", { p_id: id, p_status: status });
    if (error) throw error;
  },

  /** Rebuilds Synthia's write up for a case from the records. It never takes any action. */
  async refreshInvestigation(source: { reportId: string } | { escalationId: string }): Promise<void> {
    const { error } = await supabase.rpc("admin_refresh_investigation", {
      p_report: "reportId" in source ? source.reportId : null,
      p_escalation: "escalationId" in source ? source.escalationId : null,
    });
    if (error) throw error;
  },

  /** A warning or safety notice. The reason is the text the person will read. */
  async issueWarning(userId: string, kind: "warning" | "notice", reason: string, investigationId: string | null): Promise<void> {
    const { error } = await supabase.rpc("admin_issue_warning", { p_user: userId, p_kind: kind, p_reason: reason.trim(), p_investigation: investigationId });
    if (error) throw error;
  },

  /** Pauses chatting only, from one hour up to seven days. */
  async applyRestriction(userId: string, reason: string, hours: number, investigationId: string | null): Promise<void> {
    const { error } = await supabase.rpc("admin_apply_restriction", { p_user: userId, p_reason: reason.trim(), p_hours: hours, p_investigation: investigationId });
    if (error) throw error;
  },

  /** Approve or decline a pause that Synthia proposed. */
  async decideSafetyAction(id: string, decision: "approved" | "declined", note: string): Promise<void> {
    const { error } = await supabase.rpc("admin_decide_safety_action", { p_id: id, p_decision: decision, p_note: note.trim() === "" ? null : note.trim() });
    if (error) throw error;
  },

  async liftRestriction(id: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc("admin_lift_restriction", { p_id: id, p_reason: reason.trim() === "" ? null : reason.trim() });
    if (error) throw error;
  },

  /** Uses the existing administrator only function. Synthia has no way to call it. */
  async setRestrictionAuthority(level: "independent" | "owner_approval"): Promise<void> {
    const { error } = await supabase.rpc("admin_set_capability", { p_key: "apply_temp_restriction", p_level: level, p_enabled: true });
    if (error) throw error;
  },
};
