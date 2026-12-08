import { supabase } from "../lib/supabase";
import type { Session, SessionSummary, Message, MessageRole, MessageFeedback, Attachment } from "./conversation.model";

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
  feedback ? : MessageFeedback | null;
  attachments ? : Attachment[] | null;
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
 * `sessions` and `messages` is the actual security boundary, every query
 * here already only touches rows the authenticated caller owns.
 */
/** Last message, time and "has the person spoken" for each of these conversations, newest activity first. */
async function summarise(sessions: Session[], perSession = 60, cap = 1000): Promise < SessionSummary[] > {
  if (sessions.length === 0) return [];
  const { data: rows, error } = await supabase
  .from(MESSAGES_TABLE)
  .select("session_id, role, content, created_at")
  .in("session_id", sessions.map((s) => s.id))
  .order("created_at", { ascending: false })
  .limit(Math.min(cap, perSession * sessions.length));
  if (error) throw error;
  
  const last = new Map < string,
    { content: string;createdAt: string } > ();
  const started = new Set < string > ();
  for (const row of (rows as { session_id: string;role: MessageRole;content: string;created_at: string } [] | null) ?? []) {
    if (!last.has(row.session_id)) last.set(row.session_id, { content: row.content, createdAt: row.created_at });
    if (row.role === "user") started.add(row.session_id);
  }
  const summaries = sessions.map((session) => {
    const tail = last.get(session.id);
    return {
      session,
      preview: (tail?.content ?? "").replace(/\s+/g, " ").trim().slice(0, 120),
      lastAt: tail?.createdAt ?? session.createdAt,
      started: started.has(session.id),
    };
  });
  summaries.sort((x, y) => Date.parse(y.lastAt) - Date.parse(x.lastAt));
  return summaries;
}

/** Lookups of "latest chat, or create the first one" that are running right now, by person and character. */
const pendingOpen = new Map < string, Promise < Session >> ();

async function lookupOrCreateSession(userId: string, characterId: string): Promise < Session > {
  const { data, error } = await supabase
  .from(SESSIONS_TABLE)
  .select()
  .eq("user_id", userId)
  .eq("character_id", characterId)
  .order("updated_at", { ascending: false })
  .order("created_at", { ascending: false })
  .limit(1)
  .maybeSingle();
  if (error) throw error;
  if (data) return toSession(data as SessionRow);

  return conversationRepository.createSession(userId, characterId);
}

export const conversationRepository = {
  async createSession(userId: string, characterId: string): Promise < Session > {
    const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .insert({ user_id: userId, character_id: characterId })
    .select()
    .single();
    if (error) throw error;
    return toSession(data as SessionRow);
  },
  
  async getSession(sessionId: string): Promise < Session | null > {
    const { data, error } = await supabase.from(SESSIONS_TABLE).select().eq("id", sessionId).maybeSingle();
    if (error) throw error;
    return data ? toSession(data as SessionRow) : null;
  },
  
  /**
   * The conversation this person was last in with this character, creating the first one on first contact.
   * A person can have many conversations with one character; this picks the most recently active.
   */
  async getOrCreateSession(userId: string, characterId: string): Promise < Session > {
    // Two calls for the same person and character at the same moment (a double tap, or React running an
    // effect twice in development) share one lookup, so a first chat can never be created twice.
    const key = `${userId}:${characterId}`;
    const running = pendingOpen.get(key);
    if (running) return running;
    const job = lookupOrCreateSession(userId, characterId).finally(() => {
      pendingOpen.delete(key);
    });
    pendingOpen.set(key, job);
    return job;
  },
  
  /**
   * This person's most recently active conversation with this character, and whether they have said anything in it.
   * Two small reads (no message history), used by New chat to decide between reusing a still-empty chat and starting one.
   */
  async getLatestSessionBrief(userId: string, characterId: string): Promise < { session: Session;started: boolean } | null > {
    const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .select()
    .eq("user_id", userId)
    .eq("character_id", characterId)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const session = toSession(data as SessionRow);
    const { data: spoken, error: spokenError } = await supabase
    .from(MESSAGES_TABLE)
    .select("id")
    .eq("session_id", session.id)
    .eq("role", "user")
    .limit(1);
    if (spokenError) throw spokenError;
    return { session, started: ((spoken as unknown[] | null) ?? []).length > 0 };
  },
  
  /** A conversation by id, only if it belongs to this person and this character. Otherwise null. */
  async getOwnSession(sessionId: string, userId: string, characterId: string): Promise < Session | null > {
    const session = await conversationRepository.getSession(sessionId);
    if (!session || session.userId !== userId || session.characterId !== characterId) return null;
    return session;
  },
  
  /** Marks a conversation as just used, so it is the one that opens next time. Best effort. */
  async touchSession(sessionId: string): Promise < void > {
    await supabase.from(SESSIONS_TABLE).update({ updated_at: new Date().toISOString() }).eq("id", sessionId);
  },
  
  /** This person's conversations with one character, most recently active first. Nothing is changed. */
  async listSessionSummaries(userId: string, characterId: string, limit = 30): Promise < SessionSummary[] > {
    const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .select()
    .eq("user_id", userId)
    .eq("character_id", characterId)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
    if (error) throw error;
    return summarise(((data as SessionRow[] | null) ?? []).map(toSession));
  },
  
  /**
   * The person's most recently active conversations across all characters, newest first, only chats where
   * they have said something. Used for "Continue chatting" and "Recent activity" on Home. Nothing is changed.
   */
  async listRecentActivity(userId: string, limit = 6, window = 30): Promise < SessionSummary[] > {
    const { data, error } = await supabase
    .from(SESSIONS_TABLE)
    .select()
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(window);
    if (error) throw error;
    const all = await summarise(((data as SessionRow[] | null) ?? []).map(toSession), 25, 600);
    return all.filter((item) => item.started).slice(0, limit);
  },
  
  async listMessages(sessionId: string): Promise < Message[] > {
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
  ): Promise < Message > {
    const { data, error } = await supabase
    .from(MESSAGES_TABLE)
    .insert({ session_id: sessionId, role, content, attachments })
    .select()
    .single();
    if (error) throw error;
    return toMessage(data as MessageRow);
  },
  
  async deleteMessage(messageId: string): Promise < void > {
    const { error } = await supabase.from(MESSAGES_TABLE).delete().eq("id", messageId);
    if (error) throw error;
  },
  
  async setFeedback(messageId: string, feedback: MessageFeedback | null): Promise < void > {
    const { error } = await supabase.from(MESSAGES_TABLE).update({ feedback }).eq("id", messageId);
    if (error) throw error;
  },
  
  /** Uploads files to the user's own folder in the private bucket. */
  async uploadAttachments(userId: string, files: File[]): Promise < Attachment[] > {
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
  async removeAttachments(attachments: Attachment[]): Promise < void > {
    if (attachments.length === 0) return;
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove(attachments.map((a) => a.path)).catch(() => undefined);
  },
  
  /** A temporary link for showing an attachment. Private files never get a permanent URL. */
  async getAttachmentUrl(path: string): Promise < string | null > {
    const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUrl(path, 60 * 60);
    if (error) return null;
    return data.signedUrl;
  },
};