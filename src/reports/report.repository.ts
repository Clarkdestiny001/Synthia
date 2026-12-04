import { supabase } from "../lib/supabase";

export type ReportCategory = "inappropriate" | "harassment" | "unsafe" | "impersonation" | "other";

export const REPORT_CATEGORIES: { value: ReportCategory; label: string }[] = [
  { value: "inappropriate", label: "Inappropriate behaviour" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "unsafe", label: "Unsafe or harmful content" },
  { value: "impersonation", label: "Pretending to be someone real" },
  { value: "other", label: "Something else" },
];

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
  if (text.includes("rate_limited")) return "You have reached the report limit for now. Please try again a bit later.";
  if (text.includes("too_many_messages")) return `You can attach up to ${MAX_REPORT_MESSAGES} messages.`;
  if (text.includes("no_messages_selected")) return "Pick at least one message to attach.";
  if (text.includes("reports_unavailable")) return "Reports are switched off right now.";
  if (text.includes("messages_not_found") || text.includes("session_not_found")) return "Those messages couldn't be found. Close this and try again.";
  return "The report didn't go through. Nothing was saved. Please try again.";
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
      return { sessionId: row.id, characterId: row.character_id, characterName: character?.name ?? "Character" };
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

export const STATUS_LABEL: Record<MyReport["status"], string> = {
  received: "Received",
  under_review: "Under review",
  resolved: "Resolved",
  dismissed: "Closed",
};
