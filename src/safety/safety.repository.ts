import { supabase } from "../lib/supabase";

/**
 * What the signed in person is allowed to know about their own safety status.
 * It comes from the database function my_safety_status(), which only ever answers about the caller
 * and never returns evidence or anything about anyone else.
 */

export interface SafetyNotice {
  id: string;
  kind: "warning" | "notice";
  reason: string;
  createdAt: string;
}

export interface SafetyStatus {
  restricted: boolean;
  restriction: { id: string; reason: string; endsAt: string } | null;
  notices: SafetyNotice[];
}

export const EMPTY_SAFETY: SafetyStatus = { restricted: false, restriction: null, notices: [] };

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Reads the database answer defensively. Anything unexpected counts as "nothing to show". */
export function parseSafetyStatus(raw: unknown): SafetyStatus {
  if (!raw || typeof raw !== "object") return EMPTY_SAFETY;
  const value = raw as Record<string, unknown>;
  const r = value.restriction && typeof value.restriction === "object" ? (value.restriction as Record<string, unknown>) : null;
  const restriction = r && text(r.id) && text(r.ends_at) ? { id: text(r.id), reason: text(r.reason), endsAt: text(r.ends_at) } : null;
  const notices = Array.isArray(value.notices)
    ? value.notices
        .map((item) => {
          const n = (item ?? {}) as Record<string, unknown>;
          const kind: SafetyNotice["kind"] = n.kind === "notice" ? "notice" : "warning";
          return { id: text(n.id), kind, reason: text(n.reason), createdAt: text(n.created_at) };
        })
        .filter((n) => n.id !== "")
    : [];
  return { restricted: value.restricted === true && restriction !== null, restriction, notices };
}

export const safetyRepository = {
  async mine(): Promise<SafetyStatus> {
    const { data, error } = await supabase.rpc("my_safety_status");
    if (error) throw error;
    return parseSafetyStatus(data);
  },

  async acknowledge(id: string): Promise<void> {
    const { error } = await supabase.rpc("acknowledge_safety_notice", { p_id: id });
    if (error) throw error;
  },
};
