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

export interface AdminData {
  escalations: Escalation[];
  reports: AdminReport[];
  actions: SynthiaAction[];
  capabilities: Capability[];
}

const ESCALATION_COLUMNS =
  "id, created_by, session_id, report_id, summary, reason, priority, recommended_action, status, decided_by, decided_at, decision_note, created_at";
const REPORT_COLUMNS = "id, reporter_id, session_id, character_id, character_name, category, reason, status, evidence, evidence_count, created_at";
const ACTION_COLUMNS = "id, user_id, capability_key, outcome, details, created_at";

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

/** Why an admin call failed, in plain words. */
export function adminErrorText(error: unknown): string {
  const code = String((error as { code?: unknown })?.code ?? "");
  const message = String((error as { message?: unknown })?.message ?? "");
  if (code === "42501" || message.includes("not_allowed")) return "Your account is not an administrator, so the database refused this.";
  if (code === "PGRST202" || message.includes("Could not find the function")) {
    return "This needs a database update that has not been applied yet (admin_set_report_status).";
  }
  if (message.includes("report_not_found")) return "That report no longer exists.";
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
    const [escalations, reports, actions, capabilities] = await Promise.all([
      supabase.from("escalations").select(ESCALATION_COLUMNS).order("created_at", { ascending: false }).limit(200),
      supabase.from("reports").select(REPORT_COLUMNS).order("created_at", { ascending: false }).limit(200),
      supabase.from("synthia_actions").select(ACTION_COLUMNS).order("created_at", { ascending: false }).limit(150),
      supabase.from("synthia_capabilities").select("key, label, description, level, implemented, enabled").order("key", { ascending: true }),
    ]);
    const failed = escalations.error ?? reports.error ?? actions.error ?? capabilities.error;
    if (failed) throw failed;
    return {
      escalations: (escalations.data ?? []).map((row) => mapEscalation(row as Row)),
      reports: (reports.data ?? []).map((row) => mapReport(row as Row)),
      actions: (actions.data ?? []).map((row) => mapAction(row as Row)),
      capabilities: (capabilities.data ?? []).map((row) => mapCapability(row as Row)),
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
};
