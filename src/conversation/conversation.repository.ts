import { supabase } from "../lib/supabase";
import type { Session, Message, MessageRole, MessageFeedback, Attachment } from "./conversation.model";

interface SessionRow {
  id: string;
  user_id: string;
  character_id: string;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  session_id: string;
  role: MessageRole;
  content: string;
  created_at: string;
  feedback?: MessageFeedback | null;
  attachments?: Attachment[] | null;
}

function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    userId: row.user_id,
    characterId: row.character_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at,
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    feedback: row.feedback ?? null,
  };
}

const SESSIONS_TABLE = "sessions";
const MESSAGES_TABLE = "messages";
const ATTACHMENTS_BUCKET = "attachments";

/**
 * The only file in the conversation layer that talks to Supabase.
 * conversation.engine.ts (and everything above it, including the UI) goes
 * through these functions, never the `supabase` client directly. RLS on
 * `sessions` and `messages` is the actual security boundary — every query
 * here already only touches rows the authenticated caller owns.
 */
export const conversationRepository = {
  async createSession(userId: string, characterId: string): Promise<Session> {
    const { data, error } = await supabase
      .from(SESSIONS_TABLE)
      .insert({ user_id: userId, character_id: characterId })
      .select()
      .single();
    if (error) throw error;
    return toSession(data as SessionRow);
  },

  async getSession(sessionId: string): Promise<Session | null> {
    const { data, error } = await supabase.from(SESSIONS_TABLE).select().eq("id", sessionId).maybeSingle();
    if (error) throw error;
    return data ? toSession(data as SessionRow) : null;
  },

  /** The one session for this user+character pair, creating it on first contact. */
  async getOrCreateSession(userId: string, characterId: string): Promise<Session> {
    const { data, error } = await supabase
      .from(SESSIONS_TABLE)
      .select()
      .eq("user_id", userId)
      .eq("character_id", characterId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (data) return toSession(data as SessionRow);

    return conversationRepository.createSession(userId, characterId);
  },

  async listMessages(sessionId: string): Promise<Message[]> {
    const { data, error } = await supabase
      .from(MESSAGES_TABLE)
      .select()
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return ((data as MessageRow[] | null) ?? []).map(toMessage);
  },

  async addMessage(
    sessionId: string,
    role: MessageRole,
    content: string,
    attachments: Attachment[] = []
  ): Promise<Message> {
    const { data, error } = await supabase
      .from(MESSAGES_TABLE)
      .insert({ session_id: sessionId, role, content, attachments })
      .select()
      .single();
    if (error) throw error;
    return toMessage(data as MessageRow);
  },

  async deleteMessage(messageId: string): Promise<void> {
    const { error } = await supabase.from(MESSAGES_TABLE).delete().eq("id", messageId);
    if (error) throw error;
  },

  async setFeedback(messageId: string, feedback: MessageFeedback | null): Promise<void> {
    const { error } = await supabase.from(MESSAGES_TABLE).update({ feedback }).eq("id", messageId);
    if (error) throw error;
  },

  /** Uploads files to the user's own folder in the private bucket. */
  async uploadAttachments(userId: string, files: File[]): Promise<Attachment[]> {
    const uploaded: Attachment[] = [];
    try {
      for (const file of files) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80) || "file";
        const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
        const { error } = await supabase.storage
          .from(ATTACHMENTS_BUCKET)
          .upload(path, file, { contentType: file.type || "application/octet-stream" });
        if (error) throw error;
        uploaded.push({ path, name: file.name || "file", mime: file.type || "application/octet-stream", size: file.size });
      }
    } catch (error) {
      await conversationRepository.removeAttachments(uploaded);
      throw error;
    }
    return uploaded;
  },

  /** Best effort cleanup of uploaded files (used when a send fails). */
  async removeAttachments(attachments: Attachment[]): Promise<void> {
    if (attachments.length === 0) return;
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove(attachments.map((a) => a.path)).catch(() => undefined);
  },

  /** A temporary link for showing an attachment. Private files never get a permanent URL. */
  async getAttachmentUrl(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUrl(path, 60 * 60);
    if (error) return null;
    return data.signedUrl;
  },
};
