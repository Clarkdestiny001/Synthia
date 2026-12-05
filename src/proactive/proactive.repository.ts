import { supabase } from "../lib/supabase";

export type ScheduleKind = "reminder" | "follow_up";
export type ScheduleStatus = "awaiting_confirmation" | "pending" | "processing" | "sent" | "cancelled" | "declined" | "expired" | "failed";

export interface Schedule {
  id: string;
  characterId: string;
  characterName: string;
  sessionId: string;
  kind: ScheduleKind;
  status: ScheduleStatus;
  title: string;
  eventAt: string | null;
  dueAt: string;
  createdAt: string;
  seenAt: string | null;
  /** The proposed time falls inside the person's quiet hours, so it needs a choice before it can be confirmed. */
  quietConflict: boolean;
  quietEndAt: string | null;
  /** Why it was moved or not sent, when that happened. */
  note: string | null;
}

export interface ProactiveSettings {
  enabled: boolean;
  pausedUntil: string | null;
  quietStart: string; // "HH:MM"
  quietEnd: string; // "HH:MM"
  maxPerDay: number;
}

export interface CharacterToggle {
  characterId: string;
  characterName: string;
  enabled: boolean;
}

export const DEFAULT_SETTINGS: ProactiveSettings = { enabled: true, pausedUntil: null, quietStart: "22:00", quietEnd: "08:00", maxPerDay: 5 };

const COLUMNS = "id, character_id, session_id, kind, status, event_title, event_at, due_at, created_at, seen_at, quiet_conflict, quiet_end_at, last_error, characters(name)";

interface Row {
  id: string;
  character_id: string;
  session_id: string;
  kind: ScheduleKind;
  status: ScheduleStatus;
  event_title: string;
  event_at: string | null;
  due_at: string;
  created_at: string;
  seen_at: string | null;
  quiet_conflict: boolean;
  quiet_end_at: string | null;
  last_error: string | null;
  characters: { name: string } | { name: string } [] | null;
}

function toSchedule(row: Row): Schedule {
  const character = Array.isArray(row.characters) ? row.characters[0] : row.characters;
  return {
    id: row.id,
    characterId: row.character_id,
    characterName: character?.name ?? "Your character",
    sessionId: row.session_id,
    kind: row.kind,
    status: row.status,
    title: row.event_title,
    eventAt: row.event_at,
    dueAt: row.due_at,
    createdAt: row.created_at,
    seenAt: row.seen_at,
    quietConflict: row.quiet_conflict,
    quietEndAt: row.quiet_end_at,
    note: row.last_error,
  };
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Plain words for a time, in the person's own clock. */
export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** Turns a refusal from the database into something a person can use. */
/** Plain words for a schedule that was moved or could not be sent. Nothing is dropped without saying why. */
export function noteText(note: string | null): string | null {
  switch (note) {
    case "moved_quiet_hours":
      return "Moved to when your quiet hours end.";
    case "moved_daily_limit":
      return "Moved to tomorrow because of your daily message limit.";
    case "event_passed":
      return "Not sent: the event had already happened.";
    case "too_late":
      return "Not sent: it was too late by the time it could go out.";
    case "quiet_hours":
      return "Not sent: it fell inside your quiet hours and would have arrived after the event.";
    case "daily_limit":
      return "Not sent: your daily message limit was reached and the event would have passed.";
    case "worker_lost":
      return "Not sent: something went wrong on our side.";
    default:
      return note && !note.startsWith("moved") ? "Not sent: something went wrong on our side." : null;
  }
}

/** A date for an <input type="datetime-local">, in the person's own clock. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function proactiveError(code: string | undefined): string {
  switch (code) {
    case "draft_old":
      return "This offer has expired. Ask again in the chat if you still want it.";
    case "time_passed":
      return "That time has already passed.";
    case "disabled":
      return "Proactive messages are switched off. You can turn them on in Profile, Notifications.";
    case "quiet_conflict":
      return "That time is inside your quiet hours. Pick the end of quiet hours or another time.";
    case "too_close_to_event":
      return "That is too close to the event. Pick an earlier time.";
    case "before_event":
      return "A check-in has to be after the event. Pick a later time.";
    case "bad_time":
      return "That time wasn't understood. Pick it again.";
    default:
      return "That didn't work. Nothing was changed. Please try again.";
  }
}

async function call(name: string, args: Record < string, unknown > ): Promise < { ok: boolean;error ? : string } > {
  const { data, error } = await supabase.rpc(name, args);
  if (error) return { ok: false, error: "rpc" };
  const result = (data ?? {}) as { ok ? : boolean;
    error ? : string };
  return { ok: result.ok === true, error: result.error };
}

export const proactiveRepository = {
  /** Offers waiting for a yes in this chat. Nothing in this list will be sent until it is confirmed. */
  async listDrafts(sessionId: string): Promise < Schedule[] > {
    const { data, error } = await supabase
    .from("scheduled_messages")
    .select(COLUMNS)
    .eq("session_id", sessionId)
    .eq("status", "awaiting_confirmation")
    .gte("created_at", new Date(Date.now() - 24 * 3600e3).toISOString())
    .order("created_at", { ascending: true });
    if (error) throw error;
    return ((data ?? []) as unknown as Row[]).map(toSchedule);
  },
  
  /** Everything the person has agreed to that has not been sent yet. */
  async listLive(): Promise < Schedule[] > {
    const { data, error } = await supabase
    .from("scheduled_messages")
    .select(COLUMNS)
    .in("status", ["pending", "processing"])
    .order("due_at", { ascending: true })
    .limit(50);
    if (error) throw error;
    return ((data ?? []) as unknown as Row[]).map(toSchedule);
  },
  
  /** Things the person agreed to that did not go out in the last week, each with its reason. */
  async listNotSent(): Promise < Schedule[] > {
    const { data, error } = await supabase
    .from("scheduled_messages")
    .select(COLUMNS)
    .in("status", ["expired", "failed"])
    .not("confirmed_at", "is", null)
    .gte("updated_at", new Date(Date.now() - 7 * 24 * 3600e3).toISOString())
    .order("updated_at", { ascending: false })
    .limit(10);
    if (error) throw error;
    return ((data ?? []) as unknown as Row[]).map(toSchedule);
  },
  
  /** Messages a character sent on its own that the person has not opened yet. */
  async listUnseen(): Promise < Schedule[] > {
    const { data, error } = await supabase
    .from("scheduled_messages")
    .select(COLUMNS)
    .eq("status", "sent")
    .is("seen_at", null)
    .order("sent_at", { ascending: false })
    .limit(10);
    if (error) throw error;
    return ((data ?? []) as unknown as Row[]).map(toSchedule);
  },
  
  /** choice: keep the proposed time, use the end of quiet hours, or a time the person picked (their own clock). */
  confirm: (id: string, choice: "keep" | "quiet_end" | "custom" = "keep", dueLocal ? : string) =>
    call("proactive_confirm", { p_id: id, p_choice: choice, p_due_local: dueLocal ?? null, p_tz: browserTimeZone() }),
  decline: (id: string) => call("proactive_decline", { p_id: id }),
  cancel: (id: string) => call("proactive_cancel", { p_id: id }),
  
  async markSeen(sessionId: string): Promise < void > {
    await supabase.rpc("proactive_mark_seen", { p_session_id: sessionId });
  },
  
  async getSettings(): Promise < ProactiveSettings > {
    const { data, error } = await supabase.from("proactive_settings").select("enabled, paused_until, quiet_start, quiet_end, max_per_day").maybeSingle();
    if (error) throw error;
    if (!data) return DEFAULT_SETTINGS;
    const row = data as { enabled: boolean;paused_until: string | null;quiet_start: string;quiet_end: string;max_per_day: number };
    return {
      enabled: row.enabled,
      pausedUntil: row.paused_until && Date.parse(row.paused_until) > Date.now() ? row.paused_until : null,
      quietStart: row.quiet_start.slice(0, 5),
      quietEnd: row.quiet_end.slice(0, 5),
      maxPerDay: row.max_per_day,
    };
  },
  
  saveSettings(settings: ProactiveSettings) {
    return call("proactive_save_settings", {
      p_enabled: settings.enabled,
      p_paused_until: settings.pausedUntil,
      p_quiet_start: settings.quietStart,
      p_quiet_end: settings.quietEnd,
      p_tz: browserTimeZone(),
      p_max: settings.maxPerDay,
    });
  },
  
  /** The person's chats with ordinary characters, each with its own on/off switch. */
  async listCharacterToggles(): Promise < CharacterToggle[] > {
    const [sessions, switches] = await Promise.all([
      supabase.from("sessions").select("character_id, updated_at, characters!inner(name, is_system)").eq("characters.is_system", false).order("updated_at", { ascending: false }).limit(50),
      supabase.from("proactive_character_settings").select("character_id, enabled"),
    ]);
    if (sessions.error) throw sessions.error;
    const off = new Map(((switches.data ?? []) as { character_id: string;enabled: boolean } []).map((row) => [row.character_id, row.enabled]));
    const seen = new Set < string > ();
    const list: CharacterToggle[] = [];
    for (const row of (sessions.data ?? []) as unknown as { character_id: string;characters: { name: string } | { name: string } [] } []) {
      if (seen.has(row.character_id)) continue;
      seen.add(row.character_id);
      const character = Array.isArray(row.characters) ? row.characters[0] : row.characters;
      list.push({ characterId: row.character_id, characterName: character?.name ?? "Character", enabled: off.get(row.character_id) ?? true });
    }
    return list;
  },
  
  setCharacter: (characterId: string, enabled: boolean) => call("proactive_set_character", { p_character_id: characterId, p_enabled: enabled }),
  
  async isCharacterEnabled(characterId: string): Promise < boolean > {
    const { data } = await supabase.from("proactive_character_settings").select("enabled").eq("character_id", characterId).maybeSingle();
    return (data as { enabled: boolean } | null)?.enabled ?? true;
  },
  
  /**
   * Asks the server to send anything of this person's that is already due. The database scheduler does this
   * every minute on its own; this only makes sure a late message shows up the moment the app is opened.
   */
  async runDueNow(): Promise < void > {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      await fetch("/api/run-schedules", { method: "POST", headers: { authorization: `Bearer ${token}` } });
    } catch {
      /* best effort, the scheduler will still send it */
    }
  },
};