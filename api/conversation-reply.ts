import {
  DEFAULT_GROQ_MODEL,
  GROQ_FALLBACK_MODELS,
  HISTORY_MAX_CHARS,
  HISTORY_MAX_MESSAGES,
  profileFor,
  retryCeiling,
  supportsReasoningEffort,
  type Tier,
} from "./_lib/models";
import {
  CODE_CALL_TIMEOUT_MS,
  CODE_DEADLINE_MS,
  cleanHistoryForModel,
  completeCutOff,
  continuationInstruction,
  hasOpenFence,
  isCodeFollowUp,
  isContinueRequest,
  keepAliveResponse,
  markTruncated,
  previousCutOff,
  shapeManualContinuation,
} from "./_lib/longform";
import { formatContinuity, formatMemories, queryTerms, type ContinuityRow, type RetrievedMemory } from "./_lib/memory";
import { analyzeConversation } from "./_lib/adaptive";
import { checkReminderAgainstChat, reconcileDraftReply, stripReminderSentences, withoutReminderNotes, isReminderNote, type DraftNote, type ReminderChat } from "./_lib/reminderGuard";
import { requireEligible, providerAccess, providerPermitted, type PolicyResult } from "./_lib/policy";
import { trackUsage } from "./_lib/usage";
import { PROBE_REPLIES, classifyProbe, type ProbeCategory } from "./_lib/probes";
import {
  BUDGETS,
  TIMEOUTS,
  beginCall,
  callTimeoutMs,
  classifyStatus,
  classifyThrown,
  clearCooldown,
  commitPlan,
  cooldownKey,
  cooldownLeftMs,
  createBudget,
  logAttempt,
  logDone,
  planAfterFailure,
  retryHint,
  startCooldown,
  withDeadline,
  type FailureClass,
  type RequestBudget,
  fetchAuthUser,
  boundedFetchJson,
} from "./_lib/providerCall";
import {
  evidenceFromGemini,
  evidenceFromGroq,
  detectLookup,
  finishFailureText,
  finishSearchedText,
  guardSearchClaims,
  planSearch,
  searchSlotFree,
  stripSourcesBlock,
  supportsGroqBrowserSearch,
  takeSearchSlot,
  webSearchEligible,
  isMinorPolicy,
  isLiveToken,
  stripLiveToken,
  restrictedForMinor,
  type FailureReason,
  type SearchEvidence,
  type SearchPromptState,
  type SearchStore,
  type Turn,
} from "./_lib/websearch";
import {
  DEFAULT_CAPABILITIES,
  buildSystemPrompt,
  escalationOffered,
  classifyTier,
  type CapabilityRow,
  type PromptCharacter,
  type PromptUser,
} from "./_lib/prompt";
import { checkOwner, type OwnerCheck } from "./_lib/owner";

// Minimal type shim so this checks cleanly without adding @types/node as a
// dependency. Kept inline (not a separate .d.ts) because Vercel treats every
// file directly under /api as its own function route. (Helper files live in
// /api/_lib, and Vercel ignores folders that start with an underscore.)
declare const process: { env: Record<string, string | undefined> };

// Server-side only. This is the one place in the app that reads AI provider
// keys, the one place that talks to an AI provider, and now the one place
// that builds the prompt. The browser only says WHICH chat and WHICH message
// to answer; it never sends a system prompt, so it cannot fake one.
export const config = { runtime: "edge" };

// Which provider answers is decided by which key exists in the environment:
//   GROQ_API_KEY   -> Groq. Tried first when present.
//   GEMINI_API_KEY -> Google Gemini. The backup when Groq is busy or down,
//                     or the only provider if there is no Groq key.
// GROQ_MODEL (optional) overrides the first Groq model without a code change.
// GEMINI_MODEL (optional) sets the Gemini model name (default below).

// Remembers which model last worked for this account, so later messages go
// straight to it instead of retrying models that returned "not available".
let lastWorkingGroqModel: string | null = null;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";
function geminiModelName(): string {
  return process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
}
/**
 * Models tried, in order, for a grounded (Google Search) call. Google's own list of grounding models does not include
 * every Gemini model, so a model that refuses or does not exist is skipped and the next one is tried. GEMINI_SEARCH_MODEL
 * can name the one to try first. The first model that really ran a search is remembered for the next lookup.
 */
let lastWorkingGeminiSearchModel: string | null = null;
function geminiSearchModels(): string[] {
  const configured = (process.env.GEMINI_SEARCH_MODEL || "").trim();
  const list = [lastWorkingGeminiSearchModel, configured, "gemini-3.6-flash", "gemini-3.8-flash", "gemini-2.5-flash", geminiModelName()];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of list) {
    if (name && /^[A-Za-z0-9._-]{1,64}$/.test(name) && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}
function geminiUrl(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

// Same Supabase project the client already talks to. The anon key is public
// by design. Every database read below also carries the USER's own token, so
// row level security decides what can be read, exactly as in the browser.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

type Provider = "groq" | "gemini";

export type UpstreamResult =
  | {
      ok: true;
      text: string;
      model?: string;
      toolOk?: boolean;
      /** The reply hit the length limit and could not be completed. It must be marked as unfinished. */
      truncated?: boolean;
      /** A model after the first choice answered. */
      backup?: boolean;
      /** What the provider's own search did, when search was attached to the call that produced this text. */
      evidence?: SearchEvidence;
    }
  | {
      ok: false;
      response: Response;
      /** Why it failed, for the server's own decisions and logs. Never shown to the person. */
      cls?: FailureClass;
      /** False when another provider must not be asked either (safety refusal, request cancelled). */
      crossProvider?: boolean;
      /** An action tool already ran before this failure, so no later attempt may run tools again. */
      toolOk?: boolean;
    };

/** The failed shape of UpstreamResult. */
type Failure = Extract<UpstreamResult, { ok: false }>;

/** Per request search settings handed to the provider calls. */
interface SearchCall {
  /** Upper limit for one search call, so a slow search never hangs the chat. */
  timeoutMs: number;
  /** A moment this pass must not run past. Used by the second pass of a lookup, which has no keep-alive behind it. */
  hardDeadlineAt?: number;
}

// Web search limits live with this instance of the server. See the delivery report: this is a best effort
// guard, not an exact count across all instances.
const searchStore: SearchStore = new Map();
/**
 * One search call is abandoned after this long. A normal reply then follows, so the person is not left waiting.
 * WEB_SEARCH_TIMEOUT_MS is optional and only exists so tests do not wait 35 seconds. Production needs no setting.
 */
function searchTimeoutMs(): number {
  const raw = Number(process.env.WEB_SEARCH_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 200 && raw <= 60_000 ? raw : 35_000;
}

interface AuthedUser {
  id: string;
  token: string;
  metadata: Record<string, unknown>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function hasProvider(provider: Provider): boolean {
  return Boolean(provider === "groq" ? process.env.GROQ_API_KEY : process.env.GEMINI_API_KEY);
}

/**
 * Verifies the caller's Supabase access token (the same session AuthProvider
 * manages client-side). Returns the user's id, token and account details, or
 * null for anything invalid. Plain fetch on purpose: the SDK assumes a browser.
 */
async function getAuthenticatedUser(req: Request): Promise<AuthedUser | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error("[api/conversation-reply] Supabase URL/anon key missing in this environment");
    return null;
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  // A hard deadline, so a slow sign-in service cannot use up the whole first-byte window before the AI is even asked.
  const verified = await fetchAuthUser(SUPABASE_URL, SUPABASE_ANON_KEY, match[1], req.signal);
  if (!verified) {
    console.log("[api/conversation-reply] token verification rejected or unavailable");
    return null;
  }
  return { id: verified.id, token: match[1], metadata: verified.metadata };
}

// ---------------------------------------------------------------------------
// Reading the chat from the database, as the user
// ---------------------------------------------------------------------------
async function rest<T>(token: string, path: string): Promise<T | null> {
  try {
    // The deadline covers reading the rows too, so a slow database cannot hold the chat past the first-byte window.
    const result = await boundedFetchJson<T>(
      `${SUPABASE_URL}/rest/v1/${path}`,
      { headers: { apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}` } },
      TIMEOUTS.db
    );
    if (!result.ok) {
      console.error("[api/conversation-reply] database read failed", { status: result.status });
      return null;
    }
    return result.data;
  } catch (error) {
    console.error("[api/conversation-reply] database read threw", { errorName: errorName(error) });
    return null;
  }
}

interface AttachmentRow {
  name?: string;
  mime?: string;
}

interface MessageRow {
  id: string;
  role: "user" | "character";
  content: string;
  attachments?: AttachmentRow[] | null;
}

interface CharacterRow {
  name: string;
  traits: string[] | null;
  speaking_style: string | null;
  temperament: string | null;
  backstory: string | null;
  behavioral_rules: string[] | null;
  is_system: boolean | null;
}

/** Tells the model that files were sent, since it can't see them. */
function withAttachmentNote(content: string, attachments?: AttachmentRow[] | null): string {
  if (!Array.isArray(attachments) || attachments.length === 0) return content;
  const list = attachments
    .map((a) => `${a.name ?? "file"} (${(a.mime ?? "").startsWith("image/") ? "photo" : "file"})`)
    .join(", ");
  const note = `[Attached: ${list}]`;
  return content ? `${content}\n${note}` : note;
}

interface ReplyContext {
  characterId: string;
  character: PromptCharacter;
  history: HistoryTurn[];
  userMessage: string;
}

/**
 * Loads everything needed to answer one message, using the user's own token.
 * The newest messages only (a bounded window), never the whole chat.
 */
async function loadContext(user: AuthedUser, sessionId: string, userMessageId: string): Promise<ReplyContext | null> {
  // The session and its messages do not depend on each other, so ask for both at once.
  const [sessions, newestFirst] = await Promise.all([
    rest<{ id: string; user_id: string; character_id: string }[]>(
      user.token,
      `sessions?id=eq.${sessionId}&select=id,user_id,character_id`
    ),
    rest<MessageRow[]>(
      user.token,
      `messages?session_id=eq.${sessionId}&select=id,role,content,attachments&order=created_at.desc&limit=80`
    ),
  ]);
  const session = sessions?.[0];
  if (!session || session.user_id !== user.id || !UUID.test(session.character_id)) return null;

  const characters = await rest<CharacterRow[]>(
    user.token,
    `characters?id=eq.${session.character_id}&select=name,traits,speaking_style,temperament,backstory,behavioral_rules,is_system`
  );
  const row = characters?.[0];
  if (!row) return null;
  if (!newestFirst) return null;
  const messages = [...newestFirst].reverse();

  const index = messages.findIndex((message) => message.id === userMessageId);
  if (index === -1 || messages[index].role !== "user") return null;

  let before = messages.slice(0, index).slice(-HISTORY_MAX_MESSAGES);
  let total = before.reduce((sum, message) => sum + message.content.length, 0);
  while (before.length > 2 && total > HISTORY_MAX_CHARS) {
    total -= before[0].content.length;
    before = before.slice(1);
  }

  return {
    characterId: session.character_id,
    character: {
      name: row.name,
      traits: row.traits ?? [],
      speakingStyle: row.speaking_style,
      temperament: row.temperament,
      backstory: row.backstory,
      behavioralRules: row.behavioral_rules ?? [],
      isSystem: Boolean(row.is_system),
    },
    history: before.map((message) => ({
      role: message.role === "character" ? ("assistant" as const) : ("user" as const),
      content: withAttachmentNote(message.content, message.attachments),
    })),
    userMessage: withAttachmentNote(messages[index].content, messages[index].attachments),
  };
}

/** Name, gender and an age band from the account. Never the date of birth. */
function userForPrompt(metadata: Record<string, unknown>, policy: PolicyResult): PromptUser {
  const rawName = typeof metadata.full_name === "string" ? metadata.full_name : typeof metadata.name === "string" ? metadata.name : "";
  const name = rawName.replace(/\s+/g, " ").trim().slice(0, 40) || undefined;
  const gender = metadata.gender === "male" || metadata.gender === "female" ? metadata.gender : undefined;

  // The age band comes from the database decision, never from editable account metadata.
  const isMinor = policy.tier === "teen" || policy.age_result === "teen" || policy.age_result === "under_min";
  return { name, gender, isMinor };
}

// ---------------------------------------------------------------------------
// Synthia's tools. The model can only ASK for these. Each one runs here, on the
// server, as the signed in user, through a database function that checks the
// capability table, the session owner and the rate limit. The model never
// supplies a user id or a session id, and it cannot change its own permissions.
// ---------------------------------------------------------------------------
interface ToolResult {
  ok: boolean;
  message: string;
}

interface ToolKit {
  defs: unknown[];
  run: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;
  /** Reminder tool only: what was prepared in this request, if anything. */
  draft?: () => DraftNote | null;
}

const TOOL_DEFS = [
  {
    type: "function",
    function: {
      name: "check_my_reports",
      description: "Look up the status of the reports this person has submitted. Takes no arguments.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "inspect_my_report",
      description:
        "Look at one of this person's own reports in detail, using its reference (the 8 character code they were given). Only their own reports can be opened.",
      parameters: {
        type: "object",
        properties: { report_ref: { type: "string", description: "The reference code, for example A1B2C3D4." } },
        required: ["report_ref"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "escalate_to_owner",
      description:
        "Send a serious issue to Synthia's creator. Only for real safety or conduct problems they should see. Not for casual complaints.",
      parameters: {
        type: "object",
        properties: {
          summary: { type: "string", description: "One or two plain sentences saying what happened." },
          reason: { type: "string", description: "Why Synthia's creator should see this." },
          priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
          recommended_action: { type: "string", description: "What you suggest Synthia's creator does." },
          report_ref: { type: "string", description: "Optional. The reference of one of this person's own reports to attach." },
        },
        required: ["summary", "reason", "priority", "recommended_action"],
        additionalProperties: false,
      },
    },
  },
];

const OWNER_TOOL_DEFS = [
  {
    type: "function",
    function: {
      name: "owner_list_escalations",
      description: "Owner only. List escalations sent to the owner, newest first.",
      parameters: {
        type: "object",
        properties: { status: { type: "string", enum: ["open", "approved", "rejected", "resolved", "dismissed", "any"] } },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "owner_recent_activity",
      description: "Owner only. List the most recent actions in the audit log.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
];

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/**
 * Is this signed in account a platform owner? Asked of the database as the user, never decided from anything
 * the person typed (see api/_lib/owner.ts). A failed check is reported as its own status so the log can tell it
 * apart from "not an owner". It still counts as not an owner.
 */
async function verifiedOwner(token: string): Promise<OwnerCheck> {
  return checkOwner(token, { supabaseUrl: SUPABASE_URL as string, anonKey: SUPABASE_ANON_KEY as string });
}

/**
 * True while this account has a chat pause in force. The database already refuses to save the message
 * (that is the real enforcement), so this check only saves provider spend and gives a clear answer.
 * If the check cannot be made it answers false, because the database rule still applies.
 */
async function isChatRestricted(token: string): Promise<boolean> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/has_active_chat_restriction`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}` },
      body: "{}",
    });
    if (!response.ok) return false;
    return (await response.json()) === true;
  } catch {
    return false;
  }
}

/**
 * Writes one suspicious attempt against the signed in account and returns the
 * response level (1 to 3). The count lives in the database, keyed to the account,
 * so a new chat does not reset it. If the call fails the answer is level 1, the
 * mildest, so a database hiccup can never lock anyone out.
 */
async function recordProbe(token: string, category: ProbeCategory, message: string, sessionId: string): Promise<1 | 2 | 3> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/record_probe_attempt`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}` },
      body: JSON.stringify({ p_category: category, p_excerpt: message.replace(/\s+/g, " ").trim().slice(0, 160), p_session_id: sessionId }),
    });
    if (!response.ok) return 1;
    const level = await response.json();
    return level === 3 ? 3 : level === 2 ? 2 : 1;
  } catch {
    return 1;
  }
}

async function loadCapabilities(token: string): Promise<CapabilityRow[]> {
  const rows = await rest<CapabilityRow[]>(token, "synthia_capabilities?select=key,label,level,implemented,enabled");
  return Array.isArray(rows) && rows.length > 0 ? rows : DEFAULT_CAPABILITIES;
}

function makeToolKit(user: AuthedUser, sessionId: string, capabilities: CapabilityRow[], isOwner: boolean): ToolKit {
  const live = (key: string) => capabilities.some((c) => c.key === key && c.enabled && c.implemented && c.level === "independent");
  const defs: unknown[] = [
    // The escalation tool is attached only when escalationOffered says so. It is never attached for the verified
    // owner, who has nobody to pass a request to. The prompt uses the same function, so they cannot disagree.
    ...TOOL_DEFS.filter((def) =>
      def.function.name === "escalate_to_owner" ? escalationOffered(capabilities, isOwner) : live("check_report_status")
    ),
    // Owner tools exist only when the server verified an owner. The database also
    // refuses these reads for anyone else, so this is not just a prompt rule.
    ...(isOwner ? OWNER_TOOL_DEFS : []),
  ];

  /** Finds one of THIS user's reports by its short reference. The database only returns their own rows. */
  async function findOwnReport(ref: string): Promise<{ id: string; row: Record<string, unknown> } | null> {
    const code = ref.replace(/[^0-9a-f]/gi, "").toLowerCase().slice(0, 8);
    if (code.length < 8) return null;
    const rows = await rest<Record<string, unknown>[]>(
      user.token,
      "reports?select=id,character_name,category,reason,status,evidence,evidence_count,created_at&order=created_at.desc&limit=50"
    );
    const match = rows?.find((r) => typeof r.id === "string" && r.id.slice(0, 8).toLowerCase() === code);
    return match ? { id: match.id as string, row: match } : null;
  }

  async function run(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (name === "check_my_reports" && live("check_report_status")) {
      const rows = await rest<{ character_name: string; category: string; status: string; created_at: string }[]>(
        user.token,
        "reports?select=character_name,category,status,created_at&order=created_at.desc&limit=5"
      );
      if (!rows) return { ok: false, message: "Could not read the reports right now." };
      if (rows.length === 0) return { ok: true, message: "This person has not submitted any reports." };
      const lines = rows.map((r) => `${r.created_at.slice(0, 10)}: about ${r.character_name}, ${r.category}, status ${r.status}`);
      return {
        ok: true,
        message: `Their latest reports (newest first):\n${lines.join("\n")}\nStatus "received" only means it is saved. Nobody has promised a review.`,
      };
    }

    if (name === "owner_list_escalations" && isOwner) {
      const wanted = text(args.status, 12);
      const filter = ["open", "approved", "rejected", "resolved", "dismissed"].includes(wanted) ? `&status=eq.${wanted}` : "";
      const rows = await rest<
        { id: string; summary: string; priority: string; status: string; recommended_action: string; created_at: string; report_id: string | null }[]
      >(user.token, `escalations?select=id,summary,priority,status,recommended_action,created_at,report_id&order=created_at.desc&limit=15${filter}`);
      if (!rows) return { ok: false, message: "Could not read escalations right now." };
      if (rows.length === 0) return { ok: true, message: "There are no escalations matching that." };
      return {
        ok: true,
        message: rows
          .map(
            (r) =>
              `${r.created_at.slice(0, 10)} [${r.priority}, ${r.status}] ${r.summary} | recommended: ${r.recommended_action || "none"} | report: ${r.report_id ? r.report_id.slice(0, 8).toUpperCase() : "none"}`
          )
          .join("\n"),
      };
    }

    if (name === "owner_recent_activity" && isOwner) {
      const rows = await rest<{ capability_key: string; outcome: string; created_at: string; user_id: string | null; details: { category?: string; excerpt?: string } | null }[]>(
        user.token,
        "synthia_actions?select=capability_key,outcome,created_at,user_id,details&order=created_at.desc&limit=20"
      );
      if (!rows) return { ok: false, message: "Could not read activity right now." };
      if (rows.length === 0) return { ok: true, message: "There is no recorded activity yet." };
      return { ok: true, message: rows.map((r) => `${r.created_at.slice(0, 16)} ${r.capability_key}: ${r.outcome}${r.user_id ? ` (user ${r.user_id.slice(0, 8)})` : ""}${r.details?.category ? ` [${r.details.category}] ${String(r.details.excerpt ?? "").slice(0, 100)}` : ""}`).join("\n") };
    }

    if (name === "inspect_my_report" && live("check_report_status")) {
      const found = await findOwnReport(text(args.report_ref, 40));
      if (!found) return { ok: false, message: "No report of this person's matches that reference." };
      const r = found.row;
      const evidence = Array.isArray(r.evidence) ? (r.evidence as { role?: string; content?: string }[]) : [];
      const sample = evidence
        .slice(0, 5)
        .map((m) => `${m.role === "user" ? "person" : "character"}: ${String(m.content ?? "").slice(0, 160)}`)
        .join("\n");
      return {
        ok: true,
        message: `Report about ${String(r.character_name)}. Category ${String(r.category)}. Status ${String(r.status)}. ${String(r.evidence_count)} messages attached. Their note: ${String(r.reason) || "(none)"}.\nFirst attached messages:\n${sample}\nThis is private to the person. Do not repeat it anywhere else.`,
      };
    }

    if (name === "escalate_to_owner" && isOwner) {
      return {
        ok: false,
        message:
          "Nothing was sent. This person is the platform owner, so there is nobody to pass it to. Tell them plainly what you can and cannot do, and where they can act on it themselves. Do not offer to forward it.",
      };
    }

    if (name === "escalate_to_owner" && live("escalate_to_owner")) {
      const summary = text(args.summary, 1000);
      const refText = text(args.report_ref, 40);
      let reportId: string | null = null;
      if (refText) {
        const found = await findOwnReport(refText);
        if (!found) return { ok: false, message: "Nothing was sent: no report of this person's matches that reference." };
        reportId = found.id;
      }
      if (!summary) return { ok: false, message: "Nothing was sent: a summary is required." };
      try {
        const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/synthia_escalate`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            apikey: SUPABASE_ANON_KEY as string,
            authorization: `Bearer ${user.token}`,
          },
          body: JSON.stringify({
            p_session_id: sessionId,
            p_summary: summary,
            p_reason: text(args.reason, 1000),
            p_priority: text(args.priority, 10),
            p_recommended_action: text(args.recommended_action, 500),
            p_report_id: reportId,
          }),
        });
        if (response.ok) return { ok: true, message: "Done. The issue was saved for Synthia's creator. No outcome is promised." };
        const detail = await response.text().catch(() => "");
        console.error("[api/conversation-reply] escalation rejected", { status: response.status });
        if (detail.includes("rate_limited")) return { ok: false, message: "Nothing was sent: too many escalations this hour." };
        return { ok: false, message: "Nothing was sent: the system refused it." };
      } catch (error) {
        console.error("[api/conversation-reply] escalation threw", { errorName: errorName(error) });
        return { ok: false, message: "Nothing was sent: could not reach the system." };
      }
    }

    return { ok: false, message: "That action is not available." };
  }

  return { defs, run };
}

// ---------------------------------------------------------------------------
// Reminders and check-ins for ordinary characters. The model can only prepare a
// DRAFT. The database refuses anything for another person's chat, for Synthia, or
// when the person has proactive messages off. Nothing is saved for sending until
// the person taps Confirm, which the model cannot do.
// ---------------------------------------------------------------------------
const SCHEDULE_TOOL_DEFS = [
  {
    type: "function",
    function: {
      name: "propose_schedule",
      description:
        "Prepare a reminder or a later check-in for the person. Call this ONLY after they clearly said yes and the time is clear. It creates a draft that the person must confirm on a card. It does not send or save anything by itself.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["reminder", "follow_up"], description: "reminder = before the event, follow_up = a check-in after it." },
          event_title: { type: "string", description: "Short name of the event itself, for example: Dentist appointment. Never the word reminder or check-in." },
          send_at_local: { type: "string", description: "When YOUR message goes out, the person's local time, format YYYY-MM-DDTHH:MM." },
          event_local: { type: "string", description: "Optional. When the EVENT itself happens, same format. Only if the person said so. Leave it out if unknown. Never the same as send_at_local." },
        },
        required: ["kind", "event_title", "send_at_local"],
        additionalProperties: false,
      },
    },
  },
];

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const SCHEDULE_ERRORS: Record<string, string> = {
  disabled: "Nothing was prepared: the person has proactive messages switched off. Tell them they can turn them on in Profile, Notifications.",
  paused: "Nothing was prepared: the person has paused proactive messages. Tell them they can resume in Profile, Notifications.",
  character_disabled: "Nothing was prepared: the person turned proactive messages off for you. Tell them they can change it in Profile, Notifications.",
  time_passed: "Nothing was prepared: that time has already passed. Ask for another time.",
  too_far: "Nothing was prepared: that is too far ahead. Ask for a nearer time.",
  bad_event_time: "Nothing was prepared: event_local must be clearly later than the reminder time. If you do not know the event time, leave event_local out and try again.",
  followup_before_event: "Nothing was prepared: a check-in has to come after the event. Choose a later time and try again.",
  already_scheduled: "Nothing new was prepared: something like this is already scheduled.",
  too_many: "Nothing was prepared: there are already too many waiting. Tell them they can cancel some in Profile, Notifications.",
};

function makeScheduleToolKit(user: AuthedUser, sessionId: string, timeZone: string, chat: ReminderChat): ToolKit {
  let prepared: DraftNote | null = null;
  async function run(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (name !== "propose_schedule") return { ok: false, message: "That action is not available." };
    const kind = text(args.kind, 12);
    const title = text(args.event_title, 80);
    let due = text(args.send_at_local, 20);
    let event = text(args.event_local, 20);
    if (kind !== "reminder" && kind !== "follow_up") return { ok: false, message: "Nothing was prepared: unknown kind." };
    if (!title) return { ok: false, message: "Nothing was prepared: the event needs a short name." };
    if (!LOCAL_TIME.test(due) || (event && !LOCAL_TIME.test(event))) {
      return { ok: false, message: "Nothing was prepared: the time was not in the right format. Ask the person for the time again." };
    }
    // The subject and the time must come from what the person said in this chat, never from a stored note.
    const grounded = checkReminderAgainstChat(title, due, chat, new Date(), timeZone);
    if (!grounded.ok) {
      console.log("[api/conversation-reply] propose_schedule refused", { reason: grounded.reason });
      return {
        ok: false,
        message:
          "Nothing was prepared: that subject is not something the person said in this chat. Never take a reminder's subject or time from your notes or from older chats. Ask the person ONE short question: what should the reminder be about, and when? Do not call the tool again until they answer.",
      };
    }
    if (grounded.corrected) console.log("[api/conversation-reply] propose_schedule time set from the person's own words");
    due = grounded.sendAtLocal;
    // An event time worked out for a "from now" request would no longer fit, so it is left out.
    if (grounded.corrected) event = "";
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/proactive_propose`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${user.token}` },
        body: JSON.stringify({ p_session_id: sessionId, p_kind: kind, p_title: title, p_due_local: due, p_event_local: event || null, p_tz: timeZone }),
      });
      if (!response.ok) {
        console.error("[api/conversation-reply] propose_schedule rejected", response.status);
        return { ok: false, message: "Nothing was prepared: the system refused it." };
      }
      const result = (await response.json()) as {
        ok?: boolean;
        error?: string;
        due_local?: string;
        revised?: boolean;
        title?: string;
        quiet_conflict?: boolean;
        quiet_end_local?: string;
      };
      if (result.ok) {
        prepared = {
          kind,
          title: result.title ?? title,
          requestedLocal: due,
          quietConflict: Boolean(result.quiet_conflict),
          quietEndLabel: result.quiet_conflict && result.quiet_end_local ? result.quiet_end_local : null,
        };
        const quiet = result.quiet_conflict
          ? ` That time is inside the person's quiet hours, so the card will ask them to choose the end of quiet hours (${result.quiet_end_local}) or another time. Mention that briefly.`
          : "";
        return {
          ok: true,
          message: `A draft ${kind === "reminder" ? "reminder" : "check-in"} for "${result.title ?? title}" at ${result.due_local} was prepared${result.revised ? " (it replaces the earlier draft)" : ""}. It is NOT saved yet. A card is now shown under your message and the person must tap Confirm.${quiet} Tell them to check the card, and do not say it is set.${kind === "reminder" ? " Once they confirm, you will automatically check in after the event, so you can mention that in a few words, but do not ask them to confirm it separately." : ""}`,
        };
      }
      return { ok: false, message: SCHEDULE_ERRORS[result.error ?? ""] ?? "Nothing was prepared. Ask the person to check the time and try again." };
    } catch (error) {
      console.error("[api/conversation-reply] propose_schedule threw", { errorName: errorName(error) });
      return { ok: false, message: "Nothing was prepared: could not reach the system." };
    }
  }
  return { defs: SCHEDULE_TOOL_DEFS, run, draft: () => prepared };
}

/** Is the person open to proactive messages from this character? Read as the person, so row level security applies. */
async function proactiveAllowed(token: string, characterId: string): Promise<boolean> {
  const [settings, perCharacter] = await Promise.all([
    rest<{ enabled: boolean; paused_until: string | null }[]>(token, "proactive_settings?select=enabled,paused_until"),
    rest<{ enabled: boolean }[]>(token, `proactive_character_settings?select=enabled&character_id=eq.${characterId}`),
  ]);
  const row = settings?.[0];
  if (row && (!row.enabled || (row.paused_until && Date.parse(row.paused_until) > Date.now()))) return false;
  if (perCharacter?.[0] && !perCharacter[0].enabled) return false;
  return true;
}

/** Words that put something in time. Not about what kind of event it is. */
const TIME_CUE =
  /\b(today|tonight|tomorrow|yesterday|this (week|weekend|month|morning|afternoon|evening)|next (week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on (monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in (\d+|a few|two|three|four|five) (days?|weeks?|months?|hours?)|(monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\d{1,2}(:\d{2})?\s?(am|pm)|january|february|march|april|june|july|august|september|october|november|december)\b/i;

const SCHEDULE_CLAIM =
  /\b(?:I(?:'ve| have|'ll go ahead and| just)?|I went ahead and)\s+(?:set|scheduled|saved|added|created|booked)\b[^.!?\n]{0,60}\b(?:reminder|check[- ]?in|follow[- ]?up)\b|\b(?:reminder|check[- ]?in)\b[^.!?\n]{0,30}\b(?:is|'s) (?:now )?(?:set|saved|scheduled)\b/i;
function guardScheduleClaims(reply: string, toolOk: boolean): string {
  if (toolOk || !SCHEDULE_CLAIM.test(reply)) return reply;
  return `${reply}\n\n(Heads up: nothing is actually scheduled yet.)`;
}

/**
 * Last line of defence: if Synthia says in the first person that she escalated
 * or filed something but no tool actually succeeded this turn, say so plainly.
 */
const ACTION_CLAIM =
  /\bI(?:'ve| have| just)?\s+(?:just\s+)?(?:escalated|forwarded|submitted|filed|flagged this to|passed (?:it|this|that) (?:on|up|along) to|sent (?:it|this|that) to) /i;
function guardClaims(reply: string, toolOk: boolean): string {
  if (toolOk || !ACTION_CLAIM.test(reply)) return reply;
  return `${reply}\n\nCorrection: I have not actually done that. Nothing was sent or filed from this chat.`;
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------
export default async function handler(req: Request): Promise<Response> {
  // Cheap capability check: tells the client whether any AI provider is set
  // up, without spending a call. Unauthenticated, reveals only a boolean.
  if (req.method === "GET") {
    return json({ configured: hasProvider("groq") || hasProvider("gemini") });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    return await handlePost(req);
  } catch (error) {
    console.error("[api/conversation-reply] unhandled exception in POST handler", { errorName: errorName(error) });
    return json({ error: "Something went wrong." }, 500);
  }
}

// ---------------------------------------------------------------------------
// Memory: what this character knows about this person
// ---------------------------------------------------------------------------
interface MemoryContext {
  memories: string[];
  continuity?: string;
  paused: boolean;
}

/** One database function call, as the person, that gives up quickly so a slow memory never slows the chat. */
async function memoryRpc<T>(token: string, name: string, args: Record<string, unknown>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY as string, authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error("[api/conversation-reply] memory lookup failed", { name, status: response.status });
      return null;
    }
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The notes for the character in THIS chat. The database function decides what this character may see: its own
 * private notes, plus anything the person explicitly shared with it. The character id comes from the chat itself,
 * never from the request. If memory cannot be read, the chat carries on without it.
 */
async function loadMemoryContext(
  user: AuthedUser,
  characterId: string,
  sessionId: string,
  history: HistoryTurn[],
  userMessage: string
): Promise<MemoryContext> {
  const recentUser = [userMessage, ...history.filter((turn) => turn.role === "user").slice(-2).map((turn) => turn.content)];
  const [rows, notes, settings] = await Promise.all([
    memoryRpc<RetrievedMemory[]>(user.token, "memory_retrieve", {
      p_character_id: characterId,
      p_terms: queryTerms(recentUser),
      p_limit: 12,
    }),
    memoryRpc<ContinuityRow[]>(user.token, "memory_continuity", { p_character_id: characterId, p_session_id: sessionId, p_limit: 4 }),
    rest<{ collection_paused: boolean }[]>(user.token, `memory_settings?user_id=eq.${user.id}&select=collection_paused`),
  ]);
  const now = new Date();
  // A stored note about a reminder is old data. It must never become the subject or time of a new reminder, so
  // those notes stay out of the prompt unless the person deliberately points back at an old reminder.
  const keptRows = Array.isArray(rows) ? withoutReminderNotes(rows, userMessage) : [];
  const keptNotes = Array.isArray(notes)
    ? notes.map((row) => ({
        ...row,
        summary: stripReminderSentences(row.summary ?? ""),
        open_threads: (row.open_threads ?? []).filter((thread) => !isReminderNote(thread)),
      }))
    : [];
  return {
    memories: formatMemories(keptRows, now),
    continuity: formatContinuity(keptNotes, now),
    paused: Boolean(settings?.[0]?.collection_paused),
  };
}

async function handlePost(req: Request): Promise<Response> {
  // Auth first, before anything that could spend AI quota.
  const startedAt = Date.now();
  const user = await getAuthenticatedUser(req);
  const authMs = Date.now() - startedAt;
  console.log("[api/conversation-reply] auth check", { authenticated: Boolean(user), authMs });
  if (!user) {
    return json({ error: "Unauthorized" }, 401);
  }

  const gate = await requireEligible(req, user.id, "chat", "chat");
  if (!gate.ok) return gate.response;
  if (await isChatRestricted(user.token)) return json({ error: "chat_restricted" }, 403);
  // Counts this request for billing (shadow mode: it only records, it never limits). Never waits, never fails the reply.
  trackUsage(user.id, "chat", 1);

  console.log("[api/conversation-reply] config check", { groq: hasProvider("groq"), gemini: hasProvider("gemini") });
  if (!hasProvider("groq") && !hasProvider("gemini")) {
    return json({ error: "not_configured" }, 503);
  }

  let body: { sessionId?: unknown; userMessageId?: unknown; timeZone?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  if (typeof body.sessionId !== "string" || !UUID.test(body.sessionId)) return json({ error: "Invalid request." }, 400);
  if (typeof body.userMessageId !== "string" || !UUID.test(body.userMessageId)) return json({ error: "Invalid request." }, 400);
  const timeZone = typeof body.timeZone === "string" ? body.timeZone : undefined;
  // Web search is never a setting the person manages. An old copy of the app may still send a webSearch field, and
  // it is ignored: the server decides from the conversation.

  const contextStarted = Date.now();
  const context = await loadContext(user, body.sessionId, body.userMessageId);
  const contextMs = Date.now() - contextStarted;
  if (!context) {
    return json({ error: "Couldn't find that conversation." }, 404);
  }

  // A reply of ours that was cut off carries a note in its saved text. The model never sees that note, and if
  // the person asks to continue, it is shown the earlier text exactly as it stood when it was stopped.
  const previousCut = previousCutOff(context.history);
  const continuing = previousCut && isContinueRequest(context.userMessage) ? previousCut : null;
  // Earlier replies may carry a "Sources" block written by this server. The model never needs to read it back.
  const history = cleanHistoryForModel(context.history).map((turn) =>
    turn.role === "assistant" ? { ...turn, content: stripSourcesBlock(turn.content) } : turn
  );
  if (continuing) history[history.length - 1] = { role: "assistant", content: continuing.partial };

  const isSynthia = context.character.isSystem;
  const capabilities = isSynthia ? await loadCapabilities(user.token) : undefined;
  // Owner status is checked by the server only in Synthia's chat. Ordinary avatars never get it.
  const ownerCheck: OwnerCheck = isSynthia ? await verifiedOwner(user.token) : { isOwner: false, status: "not_owner" };
  const isOwner = ownerCheck.isOwner;
  if (isSynthia) console.log("[api/conversation-reply] owner check", { status: ownerCheck.status });

  // Repeated attempts to extract confidential information. Checked here, on the server, on the
  // message itself, never left to the AI. A verified owner is never tracked or warned.
  let probeLevel = 0;
  if (isSynthia && !isOwner) {
    const category = classifyProbe(context.userMessage);
    if (category) {
      probeLevel = await recordProbe(user.token, category, context.userMessage, body.sessionId);
      console.log("[api/conversation-reply] confidential request noted", { category, probeLevel });
      // Levels 2 and 3 get a fixed reply and the AI is not called at all.
      if (probeLevel >= 2) return json({ text: PROBE_REPLIES[probeLevel as 2 | 3] });
    }
  }
  // Ordinary characters may offer reminders and check-ins, unless the person has switched them off.
  const scheduleOn =
    !isSynthia && Boolean(timeZone) && (await proactiveAllowed(user.token, context.characterId));
  const toolKit = isSynthia && capabilities
    ? makeToolKit(user, body.sessionId, capabilities, isOwner)
    : scheduleOn && timeZone
      ? makeScheduleToolKit(user, body.sessionId, timeZone, {
          recentUserMessages: [...history.filter((turn) => turn.role === "user").slice(-3).map((turn) => turn.content), context.userMessage],
          lastCharacterMessage: [...history].reverse().find((turn) => turn.role === "assistant")?.content ?? null,
        })
      : null;
  const hasTools = Boolean(toolKit && toolKit.defs.length > 0);

  // Ordinary chat keeps its small budgets. Code and whole file requests, and a short "continue" after one of
  // our replies was cut off, get the long budget.
  let tier = classifyTier(context.userMessage);
  // A message about something coming up needs a little more thought than small talk, so the offer is judged properly.
  if (scheduleOn && tier === "light" && TIME_CUE.test(context.userMessage)) tier = "standard";
  if (continuing) tier = "code";
  // "Try again" or "make it blue" right after a reply that held code or files needs the long budget too.
  if (tier !== "code" && isCodeFollowUp(context.userMessage, [...history].reverse().find((turn) => turn.role === "assistant")?.content)) tier = "code";

  // Automatic web browsing. The server reads the whole recent conversation, not only the latest message, so a
  // follow up like "try again" keeps the lookup intent of the earlier request. Eligibility is checked here, from the
  // database's own decision for this signed in person.
  const eligibility = webSearchEligible(gate.policy);
  const killSwitch = process.env.WEB_SEARCH_DISABLED === "1" || process.env.WEB_SEARCH_DISABLED === "true";
  // The raw history still carries the notes and Sources blocks this server wrote, which show an earlier lookup.
  const rawTurns: Turn[] = cleanHistoryForModel(context.history).map((turn) => ({ role: turn.role, content: turn.content }));
  const intent = continuing ? ({ needed: false } as const) : detectLookup(rawTurns, context.userMessage);
  let plan = planSearch({
    intent,
    eligible: eligibility.ok,
    killSwitch,
    restricted: isMinorPolicy(gate.policy) && restrictedForMinor(context.userMessage, intent.needed ? intent.subject : ""),
    slotAvailable: () => searchSlotFree(searchStore, user.id, Date.now()),
  });
  // Retries consume slots too, so "try again" cannot be used to get around the limit.
  if (plan.lookup && plan.search && !takeSearchSlot(searchStore, user.id, Date.now())) {
    plan = { lookup: true, search: false, why: "limit", kind: plan.kind, subject: plan.subject };
  }
  const searchNow = plan.lookup && plan.search;
  // A short reply budget is too small for a search answer. The tier only widens, it never narrows.
  if (searchNow && tier === "light") tier = "standard";
  const searchState: SearchPromptState = plan.lookup
    ? plan.search
      ? "searching"
      : "blocked"
    : eligibility.ok && !killSwitch
      ? "ready"
      : "unavailable";
  console.log("[api/conversation-reply] web search", {
    lookup: plan.lookup,
    searching: searchNow,
    kind: plan.lookup ? plan.kind : null,
    blocked: plan.lookup && !plan.search ? plan.why : null,
    eligible: eligibility.ok,
    reason: eligibility.ok ? null : eligibility.reason,
  });

  // Memory is read after the cheap checks above, and only for ordinary chat (reminders written by the scheduler
  // build their own prompt). A failure here never blocks the reply.
  const memory = await loadMemoryContext(user, context.characterId, body.sessionId, history, context.userMessage);
  console.log("[api/conversation-reply] memory", { notes: memory.memories.length, continuity: Boolean(memory.continuity), paused: memory.paused });

  const promptInput = {
    memories: memory.memories,
    continuity: memory.continuity,
    memoryPaused: memory.paused,
    character: context.character,
    user: userForPrompt(user.metadata, gate.policy),
    now: new Date(),
    timeZone,
    capabilities,
    isOwner,
    probeNotice: probeLevel === 1,
    // Read from the chat itself on every message. Nothing is stored.
    adaptive: analyzeConversation(history, context.userMessage),
    scheduleOn,
    longOutput: tier === "code" && !continuing,
    continuing: continuing ? { language: continuing.language } : undefined,
  };
  // Versions: one that mentions the action tools, one for models or backups that cannot use them, and one for a
  // model that cannot browse when a search was planned (it is told the truth: no live search in this reply).
  const searchTools = hasTools && !searchNow;
  const lookupSubject = plan.lookup ? plan.subject : undefined;
  const lookupFollowUp = plan.lookup && plan.kind === "followup";
  const prompts = {
    withTools: buildSystemPrompt({ ...promptInput, webSearch: searchState, webSearchSubject: lookupSubject, webSearchFollowUp: lookupFollowUp, toolsAvailable: searchTools, scheduleTool: scheduleOn && searchTools }),
    plain: buildSystemPrompt({ ...promptInput, webSearch: searchState, webSearchSubject: lookupSubject, webSearchFollowUp: lookupFollowUp, toolsAvailable: false, scheduleTool: false }),
    noSearch: buildSystemPrompt({ ...promptInput, webSearch: searchNow ? "failed" : searchState, toolsAvailable: false, scheduleTool: false }),
  };
  console.log("[api/conversation-reply] request shape", { historyLength: history.length, tier, tools: hasTools, continuing: Boolean(continuing) });

  const deadlineAt = tier === "code" ? startedAt + CODE_DEADLINE_MS : undefined;

  // Every pass over the providers registers its budget here, so a person who leaves stops the work done for them.
  const budgets: RequestBudget[] = [];
  let cancelled = false;
  const cancelWork = () => {
    cancelled = true;
    for (const budget of budgets) budget.cancel();
  };

  const generate = async (): Promise<Response> => {
    const modelStarted = Date.now();
    // One pass over the providers. With a search call the function tools are never attached: web pages are untrusted,
    // so nothing a page says can reach the report, escalation or schedule actions.
    const runChain = async (
      search: SearchCall | undefined,
      promptSet: { withTools: string; plain: string; noSearch: string }
    ): Promise<UpstreamResult | null> => {
      const feature = search ? "chat_lookup" : tier === "code" ? "chat_code" : "chat";
      const budget = chainBudget(feature, tier, Boolean(search), deadlineAt, req.signal, startedAt, search?.hardDeadlineAt);
      budgets.push(budget);
      if (cancelled) budget.cancel();
      let out: UpstreamResult | null = null;
      try {
        if (search) {
          // A live lookup goes to Gemini (Google Search grounding) first. Groq's browser search is only the backup.
          const began = Date.now();
          const searched = (r: UpstreamResult | null) => Boolean(r && r.ok && r.evidence && r.evidence.searched);
          if (hasProvider("gemini") && providerPermitted(gate.policy, "gemini")) {
            out = await callGeminiSearch(promptSet.plain, history, context.userMessage, tier, Math.round(search.timeoutMs * 0.65), budget);
          }
          if (!searched(out) && hasProvider("groq") && providerPermitted(gate.policy, "groq") && (await mayMoveToNextProvider(out, budget))) {
            if (out) console.log("[api/conversation-reply] Gemini lookup did not run, trying Groq browser search");
            const left = Math.max(8000, search.timeoutMs - (Date.now() - began));
            const viaGroq = await callGroq(promptSet, history, context.userMessage, tier, null, deadlineAt, { timeoutMs: left }, budget);
            if (searched(viaGroq) || !out) out = viaGroq;
          }
          return out;
        }
        if (hasProvider("groq") && providerPermitted(gate.policy, "groq")) {
          out = await callGroq(promptSet, history, context.userMessage, tier, hasTools ? toolKit : null, deadlineAt, search, budget);
        }
        // Groq busy, down or missing: Gemini takes over so the person still gets a reply. Only after a short pause when
        // the failure was a capacity problem, never after a safety refusal, and never when the request is over.
        if ((!out || !out.ok) && hasProvider("gemini") && providerPermitted(gate.policy, "gemini") && (await mayMoveToNextProvider(out, budget))) {
          if (out) console.log("[api/conversation-reply] Groq did not answer, trying Gemini");
          const priorToolOk = out && !out.ok ? Boolean(out.toolOk) : false;
          out = await callGemini(promptSet.plain, history, context.userMessage, tier, deadlineAt, search, promptSet.noSearch, budget);
          // An action already ran before Groq failed, so the reply may truthfully speak of it.
          if (out.ok && priorToolOk) out = { ...out, toolOk: true };
        }
        return out;
      } finally {
        const fin = out && out.ok ? out : null;
        logDone({
          feature,
          ok: Boolean(fin),
          budget,
          finalProvider: fin ? (fin.model && fin.model.startsWith("gemini") ? "gemini" : "groq") : null,
          finalModel: fin ? fin.model ?? null : null,
          finalClass: out && !out.ok ? out.cls ?? "other" : null,
        });
        budget.dispose();
      }
    };
    // A lookup that was needed and could not run. Nothing is answered from memory: the character only says, in its
    // own voice, that it could not check. See finishFailureText for how facts are kept out of that sentence.
    // Ordinary chat sends its first byte only when the whole reply is ready, so it has Vercel's 25 seconds in total.
    // Code replies and planned lookups are kept alive and are not held to that.
    const keptAlive = tier === "code" || plan.lookup;
    const firstByteLeftMs = () => TIMEOUTS.firstByteMs - (Date.now() - startedAt);
    const failureReply = async (reason: FailureReason): Promise<Response> => {
      const failurePrompt = buildSystemPrompt({
        ...promptInput,
        webSearch: reason === "failed" || reason === "limit" ? "failed" : "blocked",
        toolsAvailable: false,
        scheduleTool: false,
      });
      let generated: string | null = null;
      try {
        // A person who has left gets no further provider call. The fixed sentence is used and nobody reads it.
        if (cancelled) throw new Error("cancelled");
        // Without a keep-alive, a provider call is only made if it can finish inside the first-byte window. Otherwise
        // the character's fixed sentence is used, which is what happens whenever the provider cannot answer anyway.
        const maxMs = keptAlive ? undefined : firstByteLeftMs();
        if (maxMs !== undefined && maxMs < TIMEOUTS.minProviderMs) throw new Error("no_time_left");
        const said = await generateText(failurePrompt, history, context.userMessage, "light", { access: providerAccess(gate.policy), parentSignal: req.signal, maxMs });
        generated = said.ok ? said.text : null;
      } catch {
        generated = null;
      }
      console.log("[api/conversation-reply] lookup not done", { reason, totalMs: Date.now() - startedAt });
      return json({ text: finishFailureText({ generated, reason }), webSearch: { searched: false, failed: reason } });
    };
    if (plan.lookup && !plan.search) {
      const why: FailureReason = plan.why === "not_eligible" ? "notEligible" : plan.why;
      return failureReply(why);
    }

    let searchActive = searchNow;
    let result = await runChain(searchNow ? { timeoutMs: searchTimeoutMs() } : undefined, prompts);
    // The character itself recognised a time sensitive question the rules missed and asked for a lookup. The lookup
    // runs now, under the same checks as any other: eligibility, minor topic block and the rate limit.
    if (!searchActive && !plan.lookup && eligibility.ok && !killSwitch && !continuing && result && result.ok && isLiveToken(result.text)) {
      console.log("[api/conversation-reply] character asked for a live lookup");
      if (isMinorPolicy(gate.policy) && restrictedForMinor(context.userMessage)) return failureReply("restricted");
      // The first answer already used some of the wait. A lookup that was known to be needed is kept alive, so it can take
      // as long as it needs. This one is not: the reply leaves only when it is finished, so the lookup gets exactly what
      // is left of the first-byte window and is never started without a fair chance to finish.
      const left = keptAlive ? Infinity : firstByteLeftMs();
      if (left < TIMEOUTS.minProviderMs + 2000) {
        console.log("[api/conversation-reply] character asked for a lookup but no time is left", { leftMs: Math.max(0, Math.round(left)) });
        return failureReply("failed");
      }
      if (!takeSearchSlot(searchStore, user.id, Date.now())) return failureReply("limit");
      const subject = context.userMessage.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
      const lookupPrompt = buildSystemPrompt({ ...promptInput, webSearch: "searching", webSearchSubject: subject, webSearchFollowUp: false, toolsAvailable: false, scheduleTool: false });
      const failedPrompt = buildSystemPrompt({ ...promptInput, webSearch: "failed", toolsAvailable: false, scheduleTool: false });
      if (tier === "light") tier = "standard";
      searchActive = true;
      const wanted = Math.min(searchTimeoutMs(), 22_000);
      const hardDeadlineAt = keptAlive ? undefined : startedAt + TIMEOUTS.firstByteMs;
      result = await runChain(
        { timeoutMs: keptAlive ? wanted : Math.min(wanted, Math.round(left) - 1500), hardDeadlineAt },
        { withTools: lookupPrompt, plain: lookupPrompt, noSearch: failedPrompt }
      );
    }
    // A needed lookup counts only if a provider really ran its search. A reply written without it is thrown away.
    if (searchActive) {
      const searched = Boolean(result && result.ok && result.evidence && result.evidence.searched);
      if (!searched) {
        console.log("[api/conversation-reply] live search did not run on any provider", { ok: Boolean(result && result.ok) });
        diag({ note: "lookup_failed_final", providerReturnedAnswer: Boolean(result && result.ok), evidenceSearched: Boolean(result && result.ok && result.evidence && result.evidence.searched), totalMs: Date.now() - startedAt });
        return failureReply("failed");
      }
    }
    if (!result) return json({ error: "not_configured" }, 503);
    console.log("[api/conversation-reply] timing", {
      authMs,
      contextMs,
      modelMs: Date.now() - modelStarted,
      totalMs: Date.now() - startedAt,
      model: result.ok ? result.model : "none",
      ok: result.ok,
      tier,
      truncated: result.ok ? Boolean(result.truncated) : false,
    });

    if (!result.ok) return result.response;

    let text = result.text;
    if (continuing) text = shapeManualContinuation(continuing, text);
    text = isSynthia ? guardClaims(text, Boolean(result.toolOk)) : guardScheduleClaims(text, Boolean(result.toolOk));
    // A draft was prepared in this request: the words must match it, whichever model wrote them.
    const prepared = !isSynthia && result.toolOk ? toolKit?.draft?.() ?? null : null;
    if (prepared) text = reconcileDraftReply(text, prepared);
    // Sources come only from what the provider really did.
    const evidence = searchActive && result.evidence ? result.evidence : null;
    if (evidence) text = finishSearchedText({ text, evidence, truncated: result.truncated });
    else text = guardSearchClaims(stripSourcesBlock(text), false);
    // The lookup marker is an instruction to this server and never reaches the person.
    text = stripLiveToken(text);
    if (text.length === 0) return failureReply("failed");
    const outcome = { searched: Boolean(evidence), sources: evidence ? evidence.sources.length : 0 };
    if (result.truncated) {
      // Never passed off as finished: the saved text itself says it stopped, and the next "continue" resumes it.
      return json({ text: markTruncated(text, { backup: result.backup }), truncated: true, webSearch: outcome });
    }
    // A continuation is saved as its own message, so a code block it reopened must be closed.
    if (continuing && hasOpenFence(text)) text += "\n```";
    return json({ text, webSearch: outcome });
  };

  // A long code reply can outlast Vercel's 25 second wait for a first byte. Code replies and searches are kept alive.
  return tier === "code" || plan.lookup ? keepAliveResponse(generate(), cancelWork) : generate();
}


// ---------------------------------------------------------------------------------------------------------------
// Safe diagnostics for live lookups. These lines carry only: provider, model, whether a search was asked for, HTTP
// status, the provider's own error code, key NAMES of the response (never values), counts, and yes/no flags. Never
// an API key, message text, reply text, a link or anything about the person.
// ---------------------------------------------------------------------------------------------------------------
type DiagValue = string | number | boolean | null;

function diag(fields: Record<string, DiagValue>): void {
  console.log("[api/conversation-reply] search diag", fields);
}

/** Short lowercase token only, so a log line cannot carry free text by accident. */
function token(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(value) ? value : typeof value === "number" ? String(value) : null;
}

/** The provider's own error code, taken from its JSON error object. */
export function providerErrorCode(detail: string): { code: string | null; type: string | null; status: string | null } {
  try {
    const parsed = JSON.parse(detail) as { error?: { code?: unknown; type?: unknown; status?: unknown } };
    const err = parsed && typeof parsed === "object" ? parsed.error : undefined;
    return { code: token(err?.code), type: token(err?.type), status: token(err?.status) };
  } catch {
    return { code: null, type: null, status: null };
  }
}

function keyNames(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  return Object.keys(value as Record<string, unknown>)
    .filter((k) => /^[A-Za-z0-9_]{1,32}$/.test(k))
    .slice(0, 20)
    .join(",");
}

function groqDiag(model: string, data: unknown, evidence: { searched: boolean; sources: unknown[] }, finishReason: string | null, text: string): void {
  const choice = (data as { choices?: { message?: Record<string, unknown> }[] })?.choices?.[0];
  const message = choice?.message;
  const executed = message && Array.isArray(message.executed_tools) ? (message.executed_tools as unknown[]) : null;
  const toolTypes = executed
    ? executed.map((t) => token((t as { type?: unknown })?.type) ?? "?").slice(0, 6).join(",")
    : "";
  diag({
    provider: "groq",
    model,
    searchAsked: true,
    httpStatus: 200,
    messageKeys: keyNames(message),
    executedToolsPresent: executed !== null,
    executedToolsCount: executed ? executed.length : 0,
    executedToolTypes: toolTypes,
    contentChars: text.length,
    contentHasCitationMarks: /\u3010\d+\u2020/.test(text),
    finishReason: token(finishReason),
    evidenceSearched: evidence.searched,
    sourcesExtracted: evidence.sources.length,
  });
}

function geminiDiag(model: string, data: unknown, evidence: { searched: boolean; sources: unknown[] }, finishReason: unknown, text: string): void {
  const cand = (data as { candidates?: { groundingMetadata?: Record<string, unknown> }[] })?.candidates?.[0];
  const meta = cand?.groundingMetadata;
  diag({
    provider: "gemini",
    model,
    searchAsked: true,
    httpStatus: 200,
    groundingMetadataPresent: Boolean(meta),
    groundingKeys: keyNames(meta),
    queriesCount: Array.isArray(meta?.webSearchQueries) ? (meta?.webSearchQueries as unknown[]).length : 0,
    chunksCount: Array.isArray(meta?.groundingChunks) ? (meta?.groundingChunks as unknown[]).length : 0,
    contentChars: text.length,
    finishReason: token(finishReason),
    evidenceSearched: evidence.searched,
    sourcesExtracted: evidence.sources.length,
  });
}

function errorDiag(provider: "groq" | "gemini", model: string, search: boolean, status: number, detail: string, note: string): void {
  const info = providerErrorCode(detail);
  diag({ provider, model, searchAsked: search, httpStatus: status, errorCode: info.code, errorType: info.type, errorStatus: info.status, note });
}

/** Turns an upstream failure status into a code the app can explain. */
/** An error's name and nothing else. The error itself can carry request details, so it is never printed whole. */
function errorName(error: unknown): string {
  return error instanceof Error ? token(error.name) ?? "Error" : "unknown";
}

function upstreamFailure(provider: string, status: number, detail: string): Failure {
  // Logged server-side as status and error code only; the provider's error body is never forwarded or printed whole.
  const info = providerErrorCode(detail);
  console.error(`[api/conversation-reply] ${provider} responded with an error`, { status, code: info.code, type: info.type, errorStatus: info.status });
  const cls = classifyStatus(status, detail);
  // 401/402/403: bad key, billing, or access problem (a configuration failure, shown as "unavailable"). 429: rate limit.
  if (status === 401 || status === 402 || status === 403) {
    return { ok: false, response: json({ error: "ai_unavailable" }, 503), cls };
  }
  if (status === 429) {
    return { ok: false, response: json({ error: "ai_busy" }, 429), cls };
  }
  return { ok: false, response: json({ error: "The character couldn't respond right now." }, 502), cls };
}

function networkFailure(provider: string, error: unknown): Failure {
  // The error's name only. The error object can carry request details, so it is never printed whole.
  console.error(`[api/conversation-reply] network error calling ${provider}`, { name: token((error as { name?: unknown })?.name) });
  return { ok: false, response: json({ error: "Couldn't reach the character brain right now." }, 502), cls: "network" };
}

/** A call that ran past its hard deadline and was aborted. Shown as "busy": it is a temporary problem. */
function timeoutFailure(provider: string): Failure {
  console.error(`[api/conversation-reply] ${provider} call timed out and was aborted`);
  return { ok: false, response: json({ error: "ai_busy" }, 504), cls: "timeout" };
}

/** Nothing was asked: every model that could answer was resting after a rate limit, or the request was over. */
function skippedFailure(cls: FailureClass): Failure {
  if (cls === "aborted") return { ok: false, response: json({ error: "Request cancelled." }, 499), cls, crossProvider: false };
  return { ok: false, response: json({ error: "ai_busy" }, 429), cls };
}

function safetyFailure(provider: string): Failure {
  console.error(`[api/conversation-reply] ${provider} declined the request for safety reasons`);
  return { ok: false, response: json({ error: "The character didn't say anything back." }, 502), cls: "safety", crossProvider: false };
}

function emptyFailure(provider: string, data: unknown): Failure {
  // Shape only. The response itself can hold the reply text, which is not logged.
  console.error(`[api/conversation-reply] ${provider} response had no usable text`, { topLevelKeys: keyNames(data) });
  return { ok: false, response: json({ error: "The character didn't say anything back." }, 502), cls: "empty" };
}

/** The default time one ordinary or code call may take, by tier. */
function wantedTimeoutMs(tier: Tier): number {
  return tier === "code" ? CODE_CALL_TIMEOUT_MS : TIMEOUTS.chat[tier];
}

/** The budget for one pass over the providers. Chat is bounded by the platform's first byte rule, code by its own deadline. */
function chainBudget(feature: string, tier: Tier, search: boolean, deadlineAt: number | undefined, parent?: AbortSignal, startedAt?: number, hardDeadlineAt?: number): RequestBudget {
  if (search) {
    const natural = Date.now() + searchTimeoutMs() + 5000;
    return createBudget(feature, BUDGETS.lookup, { deadlineAt: hardDeadlineAt !== undefined ? Math.min(natural, hardDeadlineAt) : natural, parentSignal: parent });
  }
  if (tier === "code") return createBudget(feature, BUDGETS.code, { deadlineAt: deadlineAt ?? Date.now() + CODE_DEADLINE_MS, parentSignal: parent });
  return createBudget(feature, BUDGETS.chat, { deadlineAt: (startedAt ?? Date.now()) + TIMEOUTS.chatDeadlineMs, parentSignal: parent });
}

/**
 * May the request move on to another provider after `prior` failed? A safety refusal or a cancelled request never
 * moves on. Otherwise one failover is spent, after a short jittered pause when the failure was a capacity problem.
 */
async function mayMoveToNextProvider(prior: UpstreamResult | null, budget: RequestBudget): Promise<boolean> {
  if (!prior || prior.ok) return true;
  if (budget.signal.aborted || prior.crossProvider === false || prior.cls === "safety" || prior.cls === "aborted") return false;
  const plan = planAfterFailure(prior.cls ?? "other", { retryAfterMs: null, budget });
  return commitPlan({ ...plan, action: "failover", crossProvider: true }, budget);
}

// ---------------------------------------------------------------------------
// Groq (OpenAI-compatible chat completions)
// ---------------------------------------------------------------------------
type GroqMessage = {
  role: string;
  content: string | null;
  tool_calls?: unknown;
  tool_call_id?: string;
};

interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

type GroqOutcome =
  | { kind: "ok"; text: string; raw: string; finishReason: string | null; usage: unknown; cutOff: boolean; evidence?: SearchEvidence }
  | { kind: "search_rejected" }
  | { kind: "tool_calls"; calls: ToolCall[]; raw: unknown }
  | { kind: "unavailable" }
  | { kind: "bad_param" }
  | { kind: "empty_length" }
  | { kind: "empty"; data: unknown }
  | { kind: "error"; status: number; detail: string; retryAfterMs: number | null }
  | { kind: "network"; error: unknown }
  | { kind: "timeout" }
  | { kind: "safety" }
  | { kind: "aborted" };

/** What a finished call means for the retry rules. "ok" covers any usable answer, including a tool request. */
function groqClass(outcome: GroqOutcome): FailureClass | "ok" {
  switch (outcome.kind) {
    case "ok":
    case "tool_calls":
      return "ok";
    case "error":
      return classifyStatus(outcome.status, outcome.detail);
    case "network":
      return "network";
    case "timeout":
      return "timeout";
    case "safety":
      return "safety";
    case "aborted":
      return "aborted";
    case "unavailable":
      return "not_found";
    case "bad_param":
    case "search_rejected":
      return "invalid";
    default:
      return "empty";
  }
}

function groqMessages(systemPrompt: string, history: HistoryTurn[], userMessage: string): GroqMessage[] {
  return [
    { role: "system", content: systemPrompt },
    ...history.map((turn) => ({ role: turn.role === "assistant" ? "assistant" : "user", content: turn.content })),
    { role: "user", content: userMessage },
  ];
}

export async function callGroq(
  prompts: { withTools: string; plain: string; noSearch?: string },
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier,
  tools: ToolKit | null,
  deadlineAt?: number,
  search?: SearchCall,
  budgetIn?: RequestBudget
): Promise<UpstreamResult> {
  const budget = budgetIn ?? chainBudget("chat", tier, Boolean(search), deadlineAt);
  const preferred = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const ordered = [preferred, ...GROQ_FALLBACK_MODELS.filter((model) => model !== preferred)];
  // Large coding tasks always start with the strongest model, even if a smaller one answered last time.
  // A search always starts from the configured order, so a smaller model that answered last time cannot keep every
  // search from running.
  // A needed lookup only goes to the models that can really browse. A model that cannot would answer from memory.
  const candidates = search
    ? ordered.filter(supportsGroqBrowserSearch)
    : lastWorkingGroqModel && tier !== "code"
      ? [lastWorkingGroqModel, ...ordered.filter((model) => model !== lastWorkingGroqModel)]
      : ordered;
  // Code replies and searches keep their own limits. Everything else gets the per tier limit inside runGroqModel.
  const callTimeout = () =>
    tier === "code" ? Math.max(15_000, Math.min(CODE_CALL_TIMEOUT_MS, (deadlineAt ?? Date.now() + CODE_CALL_TIMEOUT_MS) - Date.now() - 5000)) : undefined;

  let last: Failure = {
    ok: false,
    response: json({ error: "The character couldn't respond right now." }, 502),
    cls: "other",
  };
  // Once an action tool has run (a report, an escalation, a reminder), no later attempt may run tools again.
  // Otherwise a failure after the action could make the next model do the same action twice.
  let toolsRanEver = false;
  let toolOkEver = false;
  for (let index = 0; index < candidates.length; index += 1) {
    const model = candidates[index];
    if (budget.signal.aborted) return { ...skippedFailure("aborted"), toolOk: toolOkEver };
    // A code reply must finish inside the platform's time limit, so no new model is tried when time is nearly gone.
    if (deadlineAt !== undefined && model !== candidates[0] && Date.now() > deadlineAt - 20_000) break;
    // A model that just said "slow down" is left alone for the wait it asked for (this server instance only).
    const restingFor = cooldownLeftMs(cooldownKey("groq", model));
    if (restingFor > 0) {
      console.log("[api/conversation-reply] Groq model is resting after a rate limit, skipping it", { model, restingMs: restingFor });
      last = { ...skippedFailure("rate_limited"), toolOk: toolOkEver };
      continue;
    }
    // Native browser search only goes to the models Groq lists for it. Any other model in the chain gets no search
    // tool at all and is told plainly that it cannot look things up.
    let searching = Boolean(search) && supportsGroqBrowserSearch(model);
    // Tool calling is only used on the gpt-oss models. Others get the plain prompt. A search call never carries them.
    const useTools = !search && Boolean(tools) && !toolsRanEver && model.toLowerCase().includes("gpt-oss");
    const promptFor = () => (searching ? prompts.plain : search ? prompts.noSearch ?? prompts.plain : useTools ? prompts.withTools : prompts.plain);
    const messages = groqMessages(promptFor(), history, userMessage);
    const timeoutFor = () => (searching && search ? Math.min(search.timeoutMs, callTimeout() ?? search.timeoutMs) : callTimeout());

    let toolOk = false;
    let rounds = 0;
    // One short repeat of the same call is allowed for a brief rate limit, a server hiccup or a dropped connection.
    // Anything else (bad key, bad request, safety refusal, timeout) is not repeated here.
    const withSameModelRetry = async (run: () => Promise<GroqOutcome>): Promise<GroqOutcome> => {
      let result = await run();
      for (;;) {
        const cls = groqClass(result);
        if (cls !== "rate_limited" && cls !== "server_error" && cls !== "network") return result;
        const plan = planAfterFailure(cls, { retryAfterMs: result.kind === "error" ? result.retryAfterMs : null, budget });
        if (plan.action !== "retry_same") return result;
        if (!(await commitPlan(plan, budget))) return result;
        result = await run();
      }
    };
    let outcome = await withSameModelRetry(() => runGroqModel(model, messages, tier, useTools && tools ? tools.defs : undefined, timeoutFor(), searching, budget));
    if (outcome.kind === "search_rejected") {
      // The account or model refused the search tool. Same model again, without it, and no claim of searching.
      console.log("[api/conversation-reply] Groq refused the search tool, answering this model without it", { model });
      searching = false;
      messages[0] = { role: "system", content: prompts.noSearch ?? prompts.plain };
      outcome = await runGroqModel(model, messages, tier, undefined, callTimeout(), false, budget);
    }
    // The model may ask for a tool, see the real result, then write its reply. At most two rounds.
    while (outcome.kind === "tool_calls" && tools && rounds < 2) {
      rounds += 1;
      messages.push({
        role: "assistant",
        content: null,
        tool_calls: outcome.calls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.args) },
        })),
      });
      for (const call of outcome.calls.slice(0, 3)) {
        toolsRanEver = true;
        const result = await tools.run(call.name, call.args);
        if (result.ok) {
          toolOk = true;
          toolOkEver = true;
        }
        console.log("[api/conversation-reply] tool", { name: call.name, ok: result.ok });
        messages.push({ role: "tool", tool_call_id: call.id, content: result.message });
      }
      // After the second round, no more tools: the model has to answer.
      outcome = await withSameModelRetry(() => runGroqModel(model, messages, tier, rounds < 2 && tools ? tools.defs : undefined, callTimeout(), false, budget));
    }
    if (outcome.kind === "tool_calls") outcome = { kind: "empty", data: "too many tool rounds" };

    if (outcome.kind === "unavailable") {
      if (model === lastWorkingGroqModel) lastWorkingGroqModel = null;
      console.log("[api/conversation-reply] Groq model not available for this account, trying next", { model });
      continue;
    }
    if (outcome.kind === "ok") {
      lastWorkingGroqModel = model;
      clearCooldown(cooldownKey("groq", model));
      const firstOutcome = outcome;
      // A reply that hit the length limit is continued (code) or ended at a sentence (prose), never passed off as whole.
      const finished = await completeCutOff(
        { raw: firstOutcome.raw, cutOff: firstOutcome.cutOff },
        async (partial, timeoutMs) => {
          const more = await runGroqModel(
            model,
            [...messages, { role: "assistant", content: partial }, { role: "user", content: continuationInstruction(partial) }],
            "code",
            undefined,
            timeoutMs,
            false,
            budget
          );
          return more.kind === "ok" ? { raw: more.raw, cutOff: more.cutOff } : null;
        },
        deadlineAt
      );
      if (firstOutcome.cutOff) {
        console.log("[api/conversation-reply] reply hit the length limit", {
          model,
          tier,
          continuations: finished.continuations,
          truncated: finished.truncated,
          usage: firstOutcome.usage,
        });
      }
      return {
        ok: true,
        text: finished.text,
        model,
        toolOk: toolOk || toolOkEver,
        truncated: finished.truncated,
        backup: model !== candidates[0] && model !== ordered[0],
        evidence: searching ? firstOutcome.evidence : undefined,
      };
    }

    // A failure. Work out what kind, remember a rate limit, and decide: stop, or move on after a pause.
    const cls = groqClass(outcome);
    const hint = outcome.kind === "error" ? outcome.retryAfterMs : null;
    if (outcome.kind === "network") last = networkFailure("Groq", outcome.error);
    else if (outcome.kind === "timeout") last = timeoutFailure("Groq");
    else if (outcome.kind === "safety") last = safetyFailure("Groq");
    else if (outcome.kind === "aborted") last = skippedFailure("aborted");
    else if (outcome.kind === "error") last = upstreamFailure("Groq", outcome.status, outcome.detail);
    else last = emptyFailure("Groq", null);
    last = { ...last, toolOk: toolOkEver };
    if (cls === "rate_limited") startCooldown(cooldownKey("groq", model), hint);

    const plan = planAfterFailure(cls === "ok" ? "other" : cls, { retryAfterMs: hint, budget });
    if (plan.action === "stop") return { ...last, crossProvider: plan.crossProvider };
    // The last model has no next model to move to. The caller decides about another provider.
    if (index === candidates.length - 1) break;
    if (!(await commitPlan(plan, budget))) break;
  }
  return last;
}

/**
 * One model, with the per message budget. Handles two reasoning model quirks:
 * a parameter the model rejects is dropped and retried, and a reply that ran
 * out of budget while thinking is retried once with more room.
 */
async function runGroqModel(
  model: string,
  messages: GroqMessage[],
  tier: Tier,
  toolDefs?: unknown[],
  timeoutMs?: number,
  search = false,
  budgetIn?: RequestBudget
): Promise<GroqOutcome> {
  const budget = budgetIn ?? chainBudget("chat", tier, search, undefined);
  const profile = profileFor(model);
  let cap = profile.maxTokens[tier];
  let effort: "low" | "medium" | "high" | null =
    supportsReasoningEffort(model) && profile.reasoningEffort ? profile.reasoningEffort[tier] : null;
  // Groq advises low reasoning effort for browsing: higher levels make longer sessions and burn far more tokens.
  if (search && effort) effort = "low";

  // A search can be slow and costs money, so it gets one retry at most.
  for (let attempt = 0; attempt < (search ? 2 : 3); attempt += 1) {
    const outcome = await groqCall(model, messages, profile.temperature, cap, effort, toolDefs, timeoutMs ?? wantedTimeoutMs(tier), search, budget, attempt + 1);
    if (outcome.kind === "bad_param" && effort) {
      effort = null;
      continue;
    }
    if (outcome.kind === "empty_length") {
      cap = Math.min(cap * 2, retryCeiling(tier));
      if (effort) effort = "low";
      continue;
    }
    return outcome;
  }
  return { kind: "empty", data: "retries exhausted" };
}

/**
 * One Groq request with a hard deadline. The deadline covers reading the answer too, aborts the request itself
 * (so nothing keeps running upstream) and always removes its timer. One log line per call, with labels and numbers only.
 */
async function groqCall(
  model: string,
  messages: GroqMessage[],
  temperature: number,
  maxTokens: number,
  effort: "low" | "medium" | "high" | null,
  toolDefs: unknown[] | undefined,
  timeoutMs: number,
  search: boolean,
  budget: RequestBudget,
  attempt: number
): Promise<GroqOutcome> {
  if (!beginCall(budget, "groq")) return { kind: "aborted" };
  const began = Date.now();
  let outcome: GroqOutcome;
  try {
    outcome = await withDeadline(
      callTimeoutMs(budget, timeoutMs),
      (signal) => groqCallInner(model, messages, temperature, maxTokens, effort, toolDefs, signal, search),
      budget.signal
    );
  } catch (error) {
    const cls = classifyThrown(error);
    outcome = cls === "timeout" ? { kind: "timeout" } : cls === "aborted" ? { kind: "aborted" } : { kind: "network", error };
  }
  const cls = groqClass(outcome);
  logAttempt({
    feature: budget.feature,
    provider: "groq",
    model,
    attempt,
    status: outcome.kind === "error" ? outcome.status : cls === "ok" || outcome.kind === "empty" || outcome.kind === "empty_length" ? 200 : null,
    durationMs: Date.now() - began,
    outcome: cls,
    retryAfterMs: outcome.kind === "error" ? outcome.retryAfterMs : null,
  });
  return outcome;
}

async function groqCallInner(
  model: string,
  messages: GroqMessage[],
  temperature: number,
  maxTokens: number,
  effort: "low" | "medium" | "high" | null,
  toolDefs?: unknown[],
  signal?: AbortSignal,
  search = false
): Promise<GroqOutcome> {
  const apiKey = process.env.GROQ_API_KEY as string;
  console.log("[api/conversation-reply] calling Groq", { model, maxTokens, effort, search });

  let response: Response;
  try {
    response = await fetch(GROQ_URL, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_completion_tokens: maxTokens,
        ...(effort ? { reasoning_effort: effort } : {}),
        // Request format from Groq's browser search page: tools [{ type: "browser_search" }]. Groq runs the search on
        // its side, so nothing is fetched here. "required" because a search was already decided on for this message.
        ...(search
          ? { tools: [{ type: "browser_search" }], tool_choice: "required" }
          : toolDefs && toolDefs.length > 0
            ? { tools: toolDefs, tool_choice: "auto" }
            : {}),
      }),
    });
  } catch (error) {
    if (search) diag({ provider: "groq", model, searchAsked: true, httpStatus: null, note: "network_or_timeout", errorName: token((error as { name?: unknown })?.name) });
    // Thrown on purpose: the deadline wrapper tells a timeout, a cancelled request and a network failure apart.
    throw error;
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const retryAfterMs = retryHint(response.headers, detail);
    if (response.status === 404 || detail.includes("model_not_found")) {
      const info = providerErrorCode(detail);
      console.error("[api/conversation-reply] Groq model_not_found", { model, status: response.status, code: info.code });
      return { kind: "unavailable" };
    }
    if (response.status === 400 && effort && detail.toLowerCase().includes("reasoning")) {
      return { kind: "bad_param" };
    }
    // The search tool itself was refused (not enabled for the account, or not valid for this model).
    if (search && (response.status === 400 || response.status === 403 || response.status === 422) && /tool|browser|search/i.test(detail)) {
      errorDiag("groq", model, true, response.status, detail, "search_tool_rejected");
      return { kind: "search_rejected" };
    }
    if (search) errorDiag("groq", model, true, response.status, detail, "search_call_failed");
    return { kind: "error", status: response.status, detail, retryAfterMs };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    // The deadline fired, or the person left, while the body was still arriving: that is not an "empty" answer.
    if (signal?.aborted) throw error;
    if (search) diag({ provider: "groq", model, searchAsked: true, httpStatus: response.status, note: "response_not_json" });
    return { kind: "empty", data: null };
  }

  // Function tool calls are read only on ordinary calls. On a search call Groq runs its own tool and returns the
  // final answer, and nothing in the answer may be treated as a request to run one of our actions.
  const calls = search ? [] : extractToolCalls(data);
  if (calls.length > 0) return { kind: "tool_calls", calls, raw: data };

  const parsed = extractGroq(data);
  if (!parsed.text) {
    if (search) diag({ provider: "groq", model, searchAsked: true, httpStatus: 200, messageKeys: keyNames((data as { choices?: { message?: unknown }[] })?.choices?.[0]?.message), contentChars: 0, finishReason: token(parsed.finishReason), note: "no_text" });
    // A reply the provider's own safety filter cut to nothing is not tried again anywhere else.
    if (parsed.finishReason === "content_filter") return { kind: "safety" };
    return parsed.finishReason === "length" ? { kind: "empty_length" } : { kind: "empty", data };
  }
  const groqEvidence = search ? evidenceFromGroq((data as { choices?: { message?: unknown }[] }).choices?.[0]?.message) : null;
  if (groqEvidence) groqDiag(model, data, groqEvidence, parsed.finishReason, parsed.text);
  const cutOff = parsed.finishReason === "length";
  // The text is returned whole. What to do with a cut off reply is decided by the caller, which can continue it.
  return {
    kind: "ok",
    text: parsed.text,
    raw: parsed.raw ?? parsed.text,
    finishReason: parsed.finishReason,
    usage: parsed.usage,
    cutOff,
    ...(groqEvidence ? { evidence: groqEvidence } : {}),
  };
}

function extractToolCalls(data: unknown): ToolCall[] {
  const choices = (data as { choices?: unknown })?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return [];
  const raw = (choices[0] as { message?: { tool_calls?: unknown } })?.message?.tool_calls;
  if (!Array.isArray(raw)) return [];
  const calls: ToolCall[] = [];
  for (const item of raw) {
    const entry = item as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    if (typeof entry.id !== "string" || typeof entry.function?.name !== "string") continue;
    let args: Record<string, unknown> = {};
    if (typeof entry.function.arguments === "string") {
      try {
        const parsed = JSON.parse(entry.function.arguments) as unknown;
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
      } catch {
        args = {};
      }
    }
    calls.push({ id: entry.id, name: entry.function.name, args });
  }
  return calls;
}

function extractGroq(data: unknown): { text: string | null; raw: string | null; finishReason: string | null; usage: unknown } {
  const empty = { text: null, raw: null, finishReason: null, usage: null };
  if (typeof data !== "object" || data === null) return empty;
  const usage = (data as { usage?: unknown }).usage ?? null;
  const choices = (data as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return { ...empty, usage };

  const choice = choices[0] as { message?: { content?: unknown }; finish_reason?: unknown };
  const finishReason = typeof choice.finish_reason === "string" ? choice.finish_reason : null;
  const content = choice.message?.content;
  if (typeof content !== "string") return { text: null, raw: null, finishReason, usage };

  // Some models wrap their reasoning in <think>...</think>; users never see it.
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const raw = content.replace(/<think>[\s\S]*?<\/think>/gi, "");
  return { text: cleaned.length > 0 ? cleaned : null, raw: cleaned.length > 0 ? raw : null, finishReason, usage };
}

// ---------------------------------------------------------------------------
// Gemini (the backup when Groq is busy, or the only provider without a Groq key)
// ---------------------------------------------------------------------------
const GEMINI_TOKENS: Record<Tier, number> = { light: 250, standard: 700, deep: 1500, code: 8000 };

type GeminiOutcome =
  | { kind: "ok"; text: string; raw: string; cutOff: boolean; usage: unknown; evidence?: SearchEvidence }
  | { kind: "search_rejected" }
  | { kind: "empty_length" }
  | { kind: "bad_param" }
  | { kind: "empty"; data: unknown }
  | { kind: "error"; status: number; detail: string; retryAfterMs: number | null }
  | { kind: "network"; error: unknown }
  | { kind: "timeout" }
  | { kind: "safety" }
  | { kind: "aborted" };

function geminiClass(outcome: GeminiOutcome): FailureClass | "ok" {
  switch (outcome.kind) {
    case "ok":
      return "ok";
    case "error":
      return classifyStatus(outcome.status, outcome.detail);
    case "network":
      return "network";
    case "timeout":
      return "timeout";
    case "safety":
      return "safety";
    case "aborted":
      return "aborted";
    case "bad_param":
    case "search_rejected":
      return "invalid";
    default:
      return "empty";
  }
}

/** Google blocks a prompt or a reply for safety in several ways. None of them is a reason to ask another model. */
const GEMINI_SAFETY_FINISH = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY", "RECITATION"]);

function geminiSafetyBlock(data: unknown, finish: unknown): boolean {
  const feedback = (data as { promptFeedback?: { blockReason?: unknown } })?.promptFeedback;
  if (feedback && typeof feedback.blockReason === "string" && feedback.blockReason.length > 0) return true;
  return typeof finish === "string" && GEMINI_SAFETY_FINISH.has(finish);
}

async function geminiCall(
  model: string,
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  maxTokens: number,
  minimalThinking: boolean,
  extra: HistoryTurn[],
  timeoutMs: number,
  useSearch: boolean,
  budget: RequestBudget,
  attempt: number
): Promise<GeminiOutcome> {
  const contents = [
    ...history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    { role: "user", parts: [{ text: userMessage }] },
    // Continuation turns after a cut off reply: what was written so far, then the request to carry on.
    ...extra.map((turn) => ({ role: turn.role === "assistant" ? "model" : "user", parts: [{ text: turn.content }] })),
  ];

  const requestBody = {
    contents,
    systemInstruction: { parts: [{ text: systemPrompt }] },
    generationConfig: {
      temperature: 0.75,
      maxOutputTokens: maxTokens,
      // Newer Gemini models think silently before answering, which is slow and eats the
      // reply budget. Chat does not need it.
      ...(minimalThinking ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}),
    },
    // Grounding with Google Search, format from Google's page: tools [{ google_search: {} }]. The model decides
    // which queries to run. This request carries no function declarations, so the question of mixing the two does
    // not arise. Not every Gemini model supports it, so a refusal is handled below, never assumed away.
    ...(useSearch ? { tools: [{ google_search: {} }] } : {}),
  };

  console.log("[api/conversation-reply] calling Gemini", { model, maxTokens, search: useSearch });

  if (!beginCall(budget, "gemini")) return { kind: "aborted" };
  const began = Date.now();
  let outcome: GeminiOutcome;
  try {
    outcome = await withDeadline(
      callTimeoutMs(budget, timeoutMs),
      (signal) => geminiRequest(model, requestBody, minimalThinking, signal, useSearch),
      budget.signal
    );
  } catch (error) {
    const cls = classifyThrown(error);
    outcome = cls === "timeout" ? { kind: "timeout" } : cls === "aborted" ? { kind: "aborted" } : { kind: "network", error };
  }
  const cls = geminiClass(outcome);
  logAttempt({
    feature: budget.feature,
    provider: "gemini",
    model,
    attempt,
    status: outcome.kind === "error" ? outcome.status : cls === "ok" || outcome.kind === "empty" || outcome.kind === "empty_length" ? 200 : null,
    durationMs: Date.now() - began,
    outcome: cls,
    retryAfterMs: outcome.kind === "error" ? outcome.retryAfterMs : null,
  });
  return outcome;
}

async function geminiRequest(
  model: string,
  requestBody: unknown,
  minimalThinking: boolean,
  signal: AbortSignal,
  useSearch = false
): Promise<GeminiOutcome> {
  const apiKey = process.env.GEMINI_API_KEY as string;
  let response: Response;
  try {
    response = await fetch(geminiUrl(model), {
      method: "POST",
      signal,
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    if (useSearch) diag({ provider: "gemini", model, searchAsked: true, httpStatus: null, note: "network_or_timeout", errorName: token((error as { name?: unknown })?.name) });
    // Thrown on purpose: the deadline wrapper tells a timeout, a cancelled request and a network failure apart.
    throw error;
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const retryAfterMs = retryHint(response.headers, detail);
    if (response.status === 400 && minimalThinking && detail.toLowerCase().includes("thinking")) {
      return { kind: "bad_param" };
    }
    // This model does not accept the search tool (or the account has no search quota for it).
    if (useSearch && (response.status === 400 || response.status === 404 || response.status === 403) && /tool|search|ground/i.test(detail)) {
      errorDiag("gemini", model, true, response.status, detail, "search_tool_rejected");
      return { kind: "search_rejected" };
    }
    if (useSearch) errorDiag("gemini", model, true, response.status, detail, "search_call_failed");
    return { kind: "error", status: response.status, detail, retryAfterMs };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    if (useSearch) diag({ provider: "gemini", model, searchAsked: true, httpStatus: response.status, note: "response_not_json" });
    return { kind: "empty", data: null };
  }

  const text = extractGeminiText(data, useSearch);
  const finish = (data as { candidates?: { finishReason?: unknown }[] })?.candidates?.[0]?.finishReason;
  const usage = (data as { usageMetadata?: unknown })?.usageMetadata ?? null;
  if (!text && useSearch) diag({ provider: "gemini", model, searchAsked: true, httpStatus: 200, finishReason: token(finish), note: "no_text" });
  if (!text && geminiSafetyBlock(data, finish)) return { kind: "safety" };
  if (!text) return finish === "MAX_TOKENS" ? { kind: "empty_length" } : { kind: "empty", data };
  const cutOff = finish === "MAX_TOKENS";
  const evidence = useSearch ? evidenceFromGemini((data as { candidates?: unknown[] })?.candidates?.[0]) : undefined;
  if (evidence) geminiDiag(model, data, evidence, finish, text);
  return { kind: "ok", text, raw: text, cutOff, usage, ...(evidence ? { evidence } : {}) };
}

/** One Gemini model with the per message budget. Thinking models can use up the
 *  budget before writing anything, so an empty, cut off reply is retried once with more room. */
async function runGeminiModel(
  model: string,
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier,
  extra: HistoryTurn[] = [],
  timeoutMs?: number,
  useSearch = false,
  budgetIn?: RequestBudget
): Promise<GeminiOutcome> {
  const budget = budgetIn ?? chainBudget("chat", tier, useSearch, undefined);
  let cap = GEMINI_TOKENS[tier];
  let minimalThinking = true;
  // A search costs money and time, so it gets one retry at most.
  for (let attempt = 0; attempt < (useSearch ? 2 : 3); attempt += 1) {
    const outcome = await geminiCall(model, systemPrompt, history, userMessage, cap, minimalThinking, extra, timeoutMs ?? wantedTimeoutMs(tier), useSearch, budget, attempt + 1);
    if (outcome.kind === "bad_param") {
      minimalThinking = false;
      continue;
    }
    if (outcome.kind === "empty_length") {
      cap = Math.min(cap * 3, retryCeiling(tier));
      continue;
    }
    return outcome;
  }
  return { kind: "empty", data: "retries exhausted" };
}

/** The same short, bounded repeat as for Groq: one repeat after a brief rate limit, server hiccup or dropped connection. */
async function geminiWithSameModelRetry(budget: RequestBudget, run: () => Promise<GeminiOutcome>): Promise<GeminiOutcome> {
  let result = await run();
  for (;;) {
    const cls = geminiClass(result);
    if (cls !== "rate_limited" && cls !== "server_error" && cls !== "network") return result;
    const plan = planAfterFailure(cls, { retryAfterMs: result.kind === "error" ? result.retryAfterMs : null, budget });
    if (plan.action !== "retry_same") return result;
    if (!(await commitPlan(plan, budget))) return result;
    result = await run();
  }
}

function geminiFailureResult(outcome: GeminiOutcome): Failure {
  if (outcome.kind === "network") return networkFailure("Gemini", outcome.error);
  if (outcome.kind === "timeout") return timeoutFailure("Gemini");
  if (outcome.kind === "safety") return safetyFailure("Gemini");
  if (outcome.kind === "aborted") return skippedFailure("aborted");
  if (outcome.kind === "error") return upstreamFailure("Gemini", outcome.status, outcome.detail);
  return emptyFailure("Gemini", outcome.kind === "empty" ? outcome.data : null);
}

export async function callGemini(
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier,
  deadlineAt?: number,
  search?: SearchCall,
  noSearchPrompt?: string,
  budgetIn?: RequestBudget
): Promise<UpstreamResult> {
  const budget = budgetIn ?? chainBudget("chat", tier, Boolean(search), deadlineAt);
  const model = geminiModelName();
  if (budget.signal.aborted) return skippedFailure("aborted");
  const restingFor = cooldownLeftMs(cooldownKey("gemini", model));
  if (restingFor > 0) {
    console.log("[api/conversation-reply] Gemini model is resting after a rate limit, skipping it", { model, restingMs: restingFor });
    return skippedFailure("rate_limited");
  }
  const codeTimeout = tier === "code" ? Math.max(15_000, Math.min(CODE_CALL_TIMEOUT_MS, (deadlineAt ?? Date.now() + CODE_CALL_TIMEOUT_MS) - Date.now() - 5000)) : undefined;
  const timeout = search ? Math.min(search.timeoutMs, codeTimeout ?? search.timeoutMs) : codeTimeout;
  let searching = Boolean(search);
  let outcome = await geminiWithSameModelRetry(budget, () => runGeminiModel(model, systemPrompt, history, userMessage, tier, [], timeout, searching, budget));
  if (outcome.kind === "search_rejected") {
    // This Gemini model refused Google Search. Answer without it, with the prompt that says search is unavailable.
    console.log("[api/conversation-reply] Gemini refused the search tool, answering without it", { model });
    searching = false;
    outcome = await runGeminiModel(model, noSearchPrompt ?? systemPrompt, history, userMessage, tier, [], codeTimeout, false, budget);
  }
  if (outcome.kind === "ok") {
    clearCooldown(cooldownKey("gemini", model));
    const first = outcome;
    const finished = await completeCutOff(
      { raw: first.raw, cutOff: first.cutOff },
      async (partial, timeoutMs) => {
        const more = await runGeminiModel(
          model,
          systemPrompt,
          history,
          userMessage,
          "code",
          [
            { role: "assistant", content: partial },
            { role: "user", content: continuationInstruction(partial) },
          ],
          timeoutMs,
          false,
          budget
        );
        return more.kind === "ok" ? { raw: more.raw, cutOff: more.cutOff } : null;
      },
      deadlineAt
    );
    if (first.cutOff) {
      console.log("[api/conversation-reply] Gemini reply hit the length limit", { continuations: finished.continuations, truncated: finished.truncated, usage: first.usage });
    }
    return {
      ok: true,
      text: finished.text,
      model,
      truncated: finished.truncated,
      backup: hasProvider("groq"),
      evidence: searching ? first.evidence : undefined,
    };
  }
  if (outcome.kind === "error" && classifyStatus(outcome.status, outcome.detail) === "rate_limited") {
    startCooldown(cooldownKey("gemini", model), outcome.retryAfterMs);
  }
  return geminiFailureResult(outcome);
}

/**
 * A grounded Gemini call for a live lookup. Tries the models in geminiSearchModels() until one really ran a search.
 * A model that refuses the tool, does not exist, answers without searching, times out or errors is skipped, within the
 * request's budget. Nothing here answers without a search: the caller throws away any reply that carries no search evidence.
 */
async function callGeminiSearch(
  systemPrompt: string,
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier,
  budgetMs: number,
  budgetIn?: RequestBudget
): Promise<UpstreamResult> {
  const budget = budgetIn ?? chainBudget("lookup", tier, true, undefined);
  const began = Date.now();
  let tried = 0;
  let last: Failure = { ok: false, response: json({ error: "The character couldn't respond right now." }, 502), cls: "other" };
  for (const model of geminiSearchModels()) {
    if (budget.signal.aborted) return skippedFailure("aborted");
    const left = budgetMs - (Date.now() - began);
    if (tried > 0 && left < Math.min(3000, budgetMs / 3)) break;
    if (cooldownLeftMs(cooldownKey("gemini", model)) > 0) {
      last = skippedFailure("rate_limited");
      continue;
    }
    if (tried > 0 && !(await commitPlan({ action: "failover", delayMs: 0, crossProvider: true, reason: "next_search_model" }, budget))) break;
    tried += 1;
    const outcome = await runGeminiModel(model, systemPrompt, history, userMessage, tier, [], Math.max(left, 1000), true, budget);
    if (outcome.kind === "ok") {
      clearCooldown(cooldownKey("gemini", model));
      if (outcome.evidence && outcome.evidence.searched) {
        lastWorkingGeminiSearchModel = model;
        return { ok: true, text: outcome.text, model, truncated: outcome.cutOff, backup: hasProvider("groq"), evidence: outcome.evidence };
      }
      diag({ provider: "gemini", model, searchAsked: true, note: "answered_without_search_trying_next" });
      continue;
    }
    if (model === lastWorkingGeminiSearchModel) lastWorkingGeminiSearchModel = null;
    last = geminiFailureResult(outcome);
    const cls = geminiClass(outcome);
    if (cls === "rate_limited" && outcome.kind === "error") startCooldown(cooldownKey("gemini", model), outcome.retryAfterMs);
    // Quota or key problems will not change with another model. A safety refusal is not asked again elsewhere.
    if (cls === "auth" || cls === "rate_limited" || cls === "safety" || cls === "aborted") break;
  }
  return last;
}

function extractGeminiText(data: unknown, joinParts = false): string | null {
  if (typeof data !== "object" || data === null) return null;
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const parts = (candidates[0] as { content?: { parts?: unknown } })?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;

  // A grounded answer can arrive in several text parts. Thought parts are never shown.
  if (joinParts) {
    const joined = parts
      .filter((part) => typeof (part as { text?: unknown })?.text === "string" && (part as { thought?: unknown }).thought !== true)
      .map((part) => (part as { text: string }).text)
      .join("");
    return joined.trim().length > 0 ? joined : null;
  }

  const text = (parts[0] as { text?: unknown })?.text;
  return typeof text === "string" && text.trim().length > 0 ? text : null;
}

/**
 * Writes one piece of text with no tools, for messages a character starts itself
 * (the scheduler uses this). Same providers and fallbacks as a normal reply.
 */
export async function generateText(
  system: string,
  history: HistoryTurn[],
  userMessage: string,
  tier: Tier,
  options: {
    /** Ends the work early: the person left, or the scheduler run ran out of time. */
    parentSignal?: AbortSignal;
    /** Which providers this person may use. A provider left out is never asked, not even as a backup. */
    access: { groq: boolean; gemini: boolean };
    /** The most time this call may take, when the reply has to leave before the platform's first-byte limit. */
    maxMs?: number;
  }
): Promise<{ ok: true; text: string; model?: string } | { ok: false; status: number }> {
  const { access, parentSignal } = options;
  if (!access.groq && !access.gemini) return { ok: false, status: 403 };
  if (parentSignal?.aborted) return { ok: false, status: 499 };
  // Background work (check-ins, the failure sentence of a lookup) gets the small budget: no waiting around, one
  // move to the other provider at most, and the models that just said "slow down" are left alone.
  const budget = createBudget("background", BUDGETS.background, { deadlineAt: Date.now() + Math.min(TIMEOUTS.background, options.maxMs ?? TIMEOUTS.background), parentSignal });
  let result: UpstreamResult | null = null;
  try {
    if (access.groq && hasProvider("groq")) result = await callGroq({ withTools: system, plain: system }, history, userMessage, tier, null, undefined, undefined, budget);
    if ((!result || !result.ok) && access.gemini && hasProvider("gemini") && (await mayMoveToNextProvider(result, budget))) {
      result = await callGemini(system, history, userMessage, tier, undefined, undefined, undefined, budget);
    }
  } finally {
    const fin = result && result.ok ? result : null;
    logDone({
      feature: "background",
      ok: Boolean(fin),
      budget,
      finalProvider: fin ? (fin.model && fin.model.startsWith("gemini") ? "gemini" : "groq") : null,
      finalModel: fin ? fin.model ?? null : null,
      finalClass: result && !result.ok ? result.cls ?? "other" : null,
    });
    budget.dispose();
  }
  if (!result) return { ok: false, status: 503 };
  if (!result.ok) return { ok: false, status: result.response.status };
  return { ok: true, text: result.text, model: result.model };
}
