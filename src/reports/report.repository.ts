import { supabase } from "../lib/supabase";
import { tr } from "../i18n/store";

export type ReportCategory = "inappropriate" | "harassment" | "unsafe" | "impersonation" | "other";

/** Labels are looked up when called, so they follow the interface language. Stored values stay English. */
export function reportCategories(): { value: ReportCategory; label: string }[] {
  return [
    { value: "inappropriate", label: tr("report.cat.inappropriate") },
    { value: "harassment", label: tr("report.cat.harassment") },
    { value: "unsafe", label: tr("report.cat.unsafe") },
    { value: "impersonation", label: tr("report.cat.impersonation") },
    { value: "other", label: tr("report.cat.other") },
  ];
}

export const MAX_REPORT_MESSAGES = 20;

export interface ReportableChat {
  sessionId: string;
  characterId: string;
  characterName: string;
}

export interface ReportableMessage {
  id: string;
  role: "user" | "character";
  content: string;
  createdAt: string;
}

export interface MyReport {
  id: string;
  characterName: string;
  category: ReportCategory;
  status: "received" | "under_review" | "resolved" | "dismissed";
  evidenceCount: number;
  createdAt: string;
}

/** Why a submit failed, in words a person can use. */
export function reportErrorMessage(error: unknown): string {
  const text = String((error as { message?: unknown })?.message ?? "");
  if (text.includes("rate_limited")) return tr("report.err.rateLimited");
  if (text.includes("too_many_messages")) return tr("report.err.tooMany", { max: MAX_REPORT_MESSAGES });
  if (text.includes("no_messages_selected")) return tr("report.err.noMessages");
  if (text.includes("reports_unavailable")) return tr("report.err.unavailable");
  if (text.includes("messages_not_found") || text.includes("session_not_found")) return tr("report.err.notFound");
  return tr("report.err.failed");
}

export const reportRepository = {
  /** The person's chats with ordinary (non system) characters, newest first. */
  async listReportableChats(): Promise<ReportableChat[]> {
    const { data, error } = await supabase
      .from("sessions")
      .select("id, character_id, updated_at, characters!inner(id, name, is_system)")
      .eq("characters.is_system", false)
      .order("updated_at", { ascending: false })
      .limit(30);
    if (error) throw error;
    const rows = (data ?? []) as unknown as {
      id: string;
      character_id: string;
      characters: { name: string } | { name: string }[];
    }[];
    return rows.map((row) => {
      const character = Array.isArray(row.characters) ? row.characters[0] : row.characters;
      return { sessionId: row.id, characterId: row.character_id, characterName: character?.name ?? tr("memory.aCharacter") };
    });
  },

  /** The latest messages of one chat, oldest first, so the person can pick what to attach. */
  async listRecentMessages(sessionId: string): Promise<ReportableMessage[]> {
    const { data, error } = await supabase
      .from("messages")
      .select("id, role, content, created_at")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(40);
    if (error) throw error;
    const rows = (data ?? []) as { id: string; role: "user" | "character"; content: string; created_at: string }[];
    return rows.reverse().map((row) => ({ id: row.id, role: row.role, content: row.content, createdAt: row.created_at }));
  },

  /** The only way a report is made. The server copies the messages itself. */
  async submit(sessionId: string, category: ReportCategory, reason: string, messageIds: string[]): Promise<string> {
    const { data, error } = await supabase.rpc("submit_report", {
      p_session_id: sessionId,
      p_category: category,
      p_reason: reason,
      p_message_ids: messageIds,
    });
    if (error) throw error;
    return String(data);
  },

  async listMine(): Promise<MyReport[]> {
    const { data, error } = await supabase
      .from("reports")
      .select("id, character_name, category, status, evidence_count, created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    const rows = (data ?? []) as {
      id: string;
      character_name: string;
      category: ReportCategory;
      status: MyReport["status"];
      evidence_count: number;
      created_at: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      characterName: row.character_name,
      category: row.category,
      status: row.status,
      evidenceCount: row.evidence_count,
      createdAt: row.created_at,
    }));
  },
};

export function reportReference(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export function statusLabel(status: MyReport["status"]): string {
  switch (status) {
    case "received":
      return tr("report.status.received");
    case "under_review":
      return tr("report.status.underReview");
    case "resolved":
      return tr("report.status.resolved");
    default:
      return tr("report.status.closed");
  }
}
