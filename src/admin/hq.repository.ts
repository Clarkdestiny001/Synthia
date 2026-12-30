import { supabase } from "../lib/supabase";

/**
 * Synthia HQ, the private admin chat. Reading goes through owner only row level security. Writing goes through the
 * hq_* database functions, which check the platform owner again. The reply itself comes from /api/hq-chat, which
 * verifies the owner on the server. Nothing here decides who is allowed: a non owner gets nothing back.
 */

export interface HqThread {
  id: string;
  title: string;
  archivedAt: string | null;
  updatedAt: string;
}

export interface HqMessage {
  id: string;
  role: "owner" | "synthia";
  content: string;
  createdAt: string;
}

export interface HqProposal {
  id: string;
  threadId: string;
  title: string;
  detail: string;
  status: "open" | "approved" | "dismissed";
  decisionNote: string | null;
  createdAt: string;
}

export interface HqSyncInfo {
  version: string;
  environment: string | null;
  commit: string | null;
  verified: boolean;
  recorded: boolean;
}

export type HqSendError = "forbidden" | "too_long" | "ai_unavailable" | "network" | "failed";

interface ThreadRow {
  id: string;
  title: string;
  archived_at: string | null;
  updated_at: string;
}
interface MessageRow {
  id: string;
  role: string;
  content: string;
  created_at: string;
}
interface ProposalRow {
  id: string;
  thread_id: string;
  title: string;
  detail: string;
  status: string;
  decision_note: string | null;
  created_at: string;
}

function toThread(row: ThreadRow): HqThread {
  return { id: row.id, title: row.title, archivedAt: row.archived_at, updatedAt: row.updated_at };
}
function toMessage(row: MessageRow): HqMessage {
  return { id: row.id, role: row.role === "synthia" ? "synthia" : "owner", content: row.content, createdAt: row.created_at };
}
function toProposal(row: ProposalRow): HqProposal {
  const status = row.status === "approved" || row.status === "dismissed" ? row.status : "open";
  return { id: row.id, threadId: row.thread_id, title: row.title, detail: row.detail, status, decisionNote: row.decision_note, createdAt: row.created_at };
}

export const hqRepository = {
  async listThreads(): Promise<HqThread[]> {
    const { data, error } = await supabase.from("hq_threads").select("id, title, archived_at, updated_at").order("updated_at", { ascending: false }).limit(100);
    if (error) throw error;
    return ((data ?? []) as ThreadRow[]).map(toThread);
  },

  async listMessages(threadId: string): Promise<HqMessage[]> {
    const { data, error } = await supabase
      .from("hq_messages")
      .select("id, role, content, created_at")
      .eq("thread_id", threadId)
      .order("created_at", { ascending: true })
      .limit(500);
    if (error) throw error;
    return ((data ?? []) as MessageRow[]).map(toMessage);
  },

  /** Recommendations still waiting for a decision, from every discussion. */
  async listOpenProposals(): Promise<HqProposal[]> {
    const { data, error } = await supabase
      .from("hq_proposals")
      .select("id, thread_id, title, detail, status, decision_note, created_at")
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return ((data ?? []) as ProposalRow[]).map(toProposal);
  },

  async newThread(title: string | null): Promise<string> {
    const { data, error } = await supabase.rpc("hq_new_thread", { p_title: title });
    if (error || typeof data !== "string") throw error ?? new Error("no_thread");
    return data;
  },

  async setArchived(threadId: string, archived: boolean): Promise<void> {
    const { error } = await supabase.rpc("hq_set_archived", { p_thread: threadId, p_archived: archived });
    if (error) throw error;
  },

  /** Records the owner's decision only. Nothing is carried out. */
  async decide(id: string, decision: "approved" | "dismissed"): Promise<void> {
    const { error } = await supabase.rpc("hq_decide_proposal", { p_id: id, p_decision: decision, p_note: null });
    if (error) throw error;
  },

  /** Asks the server which version it is and records it if it is a verified production deployment. No AI is used. */
  async sync(): Promise<HqSyncInfo | null> {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return null;
      const response = await fetch("/api/hq-chat", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "sync" }),
      });
      const body = (await response.json()) as Partial<HqSyncInfo> & { ok?: boolean };
      if (!response.ok || body.ok !== true || typeof body.version !== "string") return null;
      return { version: body.version, environment: body.environment ?? null, commit: body.commit ?? null, verified: body.verified === true, recorded: body.recorded === true };
    } catch {
      return null;
    }
  },

  /** Sends one message. Both messages are saved by the server, so the caller reloads the thread afterwards. */
  async send(threadId: string, message: string): Promise<{ ok: true } | { ok: false; error: HqSendError }> {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { ok: false, error: "forbidden" };
      const response = await fetch("/api/hq-chat", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ threadId, message }),
      });
      const text = await response.text();
      let body: { ok?: boolean; error?: string } = {};
      try {
        body = JSON.parse(text) as { ok?: boolean; error?: string };
      } catch {
        body = {};
      }
      if (response.ok && body.ok === true) return { ok: true };
      if (response.status === 401 || response.status === 403) return { ok: false, error: "forbidden" };
      if (body.error === "message_too_long") return { ok: false, error: "too_long" };
      if (body.error === "ai_unavailable") return { ok: false, error: "ai_unavailable" };
      return { ok: false, error: "failed" };
    } catch {
      return { ok: false, error: "network" };
    }
  },
};
