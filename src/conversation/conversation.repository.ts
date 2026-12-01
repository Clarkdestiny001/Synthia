import { supabase } from "../lib/supabase";
import type { Session, Message, MessageRole, MessageFeedback } from "./conversation.model";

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
    feedback: row.feedback ?? null,
  };
}

const SESSIONS_TABLE = "sessions";
const MESSAGES_TABLE = "messages";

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

  async addMessage(sessionId: string, role: MessageRole, content: string): Promise<Message> {
    const { data, error } = await supabase
      .from(MESSAGES_TABLE)
      .insert({ session_id: sessionId, role, content })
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
};
