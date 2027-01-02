// Turns the platform knowledge registry into the short, structured block Synthia reads in HQ.
//
// Pure functions only (no network, no database), so every rule can be tested.
//
// The rules this file enforces:
//   * IMPLEMENTED, DEPLOYED and AVAILABLE TO HER are three separate answers, worked out separately.
//   * "Deployed" is only ever "yes" when the server itself says it is a production deployment of a real commit
//     (VERCEL_ENV is production and the commit is a full hash). Preview, development or unknown is "unverified".
//     Commit messages are never read. Nothing from outside the registry becomes an instruction.
//   * Live switches (image generation paused, speech key missing, age policy off) can only make a feature look
//     MORE disabled or confirm it. They never invent a feature.
//   * Capability rows are PLATFORM settings. They describe what automatic processes, chats or the owner may do. They
//     never give Synthia a power in HQ, where she has no execution tools at all.

import { CAPABILITY_FACTS, CHANGELOG, DELIBERATE_DECISIONS, FEATURES, KNOWN_GAPS, REGISTRY_VERSION, REMOVAL_FACTS, STATUS_MEANINGS, WORDS, capabilityFact, type Decision, type Feature, type FeatureStatus, type Gap } from "./platformKnowledge";

const COMMIT = /^[0-9a-f]{40}$/;
const SAFE_WORD = /^[A-Za-z0-9._-]{1,40}$/;
const MAX_BLOCK_CHARS = 18000;

export interface Deployment {
  environment: string | null;
  commit: string | null;
  commitShort: string | null;
  /** True only for a production deployment with a real full commit hash. */
  verifiedProduction: boolean;
}

/** Reads what the running deployment says about itself. Never reads a commit message. */
export function readDeployment(env: Record<string, string | undefined>): Deployment {
  const environment = typeof env.VERCEL_ENV === "string" && SAFE_WORD.test(env.VERCEL_ENV) ? env.VERCEL_ENV : null;
  const commit = typeof env.VERCEL_GIT_COMMIT_SHA === "string" && COMMIT.test(env.VERCEL_GIT_COMMIT_SHA) ? env.VERCEL_GIT_COMMIT_SHA : null;
  return { environment, commit, commitShort: commit ? commit.slice(0, 7) : null, verifiedProduction: environment === "production" && commit !== null };
}

export interface LiveFacts {
  imageGenerationEnabled: boolean | null;
  speechConfigured: boolean | null;
  agePolicyMode: string | null;
  teenTierEnabled: boolean | null;
  billingMode: string | null;
}

export interface CapabilityRow {
  key: string;
  level: string;
  implemented: boolean;
  enabled: boolean;
}

export type DeployedState = "yes" | "unverified";

export interface ResolvedFeature {
  feature: Feature;
  state: FeatureStatus;
  stateNote: string | null;
  deployed: DeployedState;
  /** Plain words: what she can actually do about this feature. */
  toolText: string;
  /** True if she has at least one working tool for it. */
  hasTool: boolean;
}

const LEVEL_WORDS: Record<string, string> = {
  independent: "runs without approval inside the platform process",
  owner_approval: "only with the owner's approval",
  user_confirm: "only with the person's confirmation",
  unavailable: "not available",
};

/** A capability is usable only if the row exists, is implemented, is enabled and is not "unavailable". */
export function capabilityReady(row: CapabilityRow | undefined): boolean {
  return Boolean(row && row.implemented && row.enabled && row.level !== "unavailable");
}

function resolveTool(feature: Feature, rows: CapabilityRow[]): { text: string; has: boolean } {
  const parts: string[] = [];
  let has = false;
  for (const key of feature.tool?.capabilityKeys ?? []) {
    const row = rows.find((r) => r.key === key);
    if (!row) {
      parts.push(`${key}: no such capability row`);
    } else if (!row.implemented) {
      parts.push(`${key}: not built yet`);
    } else if (!row.enabled) {
      parts.push(`${key}: switched off`);
    } else if (row.level === "unavailable") {
      parts.push(`${key}: not available`);
    } else {
      has = true;
      parts.push(`${key}: ${LEVEL_WORDS[row.level] ?? row.level}`);
    }
  }
  const chatTools = feature.tool?.chatTools ?? [];
  if (chatTools.length > 0) parts.push(`in ordinary chats only (never in HQ): ${chatTools.join(", ")}`);
  if (parts.length === 0) return { text: "none", has: false };
  return { text: parts.join("; "), has };
}

export function resolveFeature(feature: Feature, live: LiveFacts, rows: CapabilityRow[], deployment: Deployment): ResolvedFeature {
  let state: FeatureStatus = feature.status;
  let stateNote: string | null = null;
  if (feature.live === "imageGeneration" && live.imageGenerationEnabled !== null) {
    state = live.imageGenerationEnabled ? "implemented" : "disabled";
    stateNote = live.imageGenerationEnabled ? "live check: switched on" : "live check: paused";
  } else if (feature.live === "speech" && live.speechConfigured !== null) {
    state = live.speechConfigured ? "implemented" : "disabled";
    stateNote = live.speechConfigured ? "live check: speech key is configured" : "live check: speech key is not configured";
  } else if (feature.live === "agePolicy" && live.agePolicyMode !== null) {
    state = live.agePolicyMode === "off" ? "disabled" : "implemented";
    stateNote = `live check: enforcement mode is ${live.agePolicyMode}${live.teenTierEnabled === false ? ", teen tier is off" : live.teenTierEnabled ? ", teen tier is on" : ""}`;
  }
  const tool = resolveTool(feature, rows);
  return { feature, state, stateNote, deployed: deployment.verifiedProduction ? "yes" : "unverified", toolText: tool.text, hasTool: tool.has };
}

export function resolveAll(live: LiveFacts, rows: CapabilityRow[], deployment: Deployment): ResolvedFeature[] {
  return FEATURES.map((feature) => resolveFeature(feature, live, rows, deployment));
}

// ---------------------------------------------------------------------------------------------
// Matching words to features and gaps
// ---------------------------------------------------------------------------------------------

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole word (or whole phrase) match, with an optional plural s. "age" does not match "manage". */
export function hasPhrase(text: string, phrase: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(phrase.toLowerCase())}s?($|[^a-z0-9])`).test(text.toLowerCase());
}

function scoreKeywords(text: string, keywords: string[], name: string): number {
  let score = 0;
  for (const keyword of keywords) if (hasPhrase(text, keyword)) score += keyword.includes(" ") ? 3 : 2;
  if (hasPhrase(text, name)) score += 3;
  return score;
}

export function matchFeatures(text: string, limit = 3): Feature[] {
  return FEATURES.map((feature) => ({ feature, score: scoreKeywords(text, feature.keywords, feature.name) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.feature);
}

export function matchGaps(text: string): Gap[] {
  return KNOWN_GAPS.filter((gap) => scoreKeywords(text, gap.keywords, gap.name) > 0);
}

// ---------------------------------------------------------------------------------------------
// Deliberate decisions, and "is this the same idea" across discussions
// ---------------------------------------------------------------------------------------------

function plainText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const LIMIT_WORDS = /\b(cannot|can not|can t|does not|doesn t|never|not able)\b/;

const COMPILED = DELIBERATE_DECISIONS.map((d) => ({ decision: d, regexes: d.patterns.map((source) => new RegExp(source)) }));

/** The deliberate decision this recommendation works against, if any. A note that only describes a limit does not count. */
export function matchDecision(title: string, detail: string): Decision | null {
  const text = plainText(`${title} ${detail}`);
  if (LIMIT_WORDS.test(text)) return null;
  for (const entry of COMPILED) if (entry.regexes.some((re) => re.test(text))) return entry.decision;
  return null;
}

/** The recommendation's own words, without the server's check note, basis and evidence lines. */
export function conceptText(title: string, detail: string): string {
  const lines = (detail ?? "").split("\n").filter((line) => !/^\s*(Checked against the platform knowledge|Basis:|Evidence:)/.test(line));
  return `${title} ${lines.join(" ")}`;
}

export interface ConceptRef {
  id: string;
  title: string;
  thread_id: string;
  detail?: string | null;
}

/** An open recommendation about the same missing feature, even when it is worded differently. */
export function findConceptDuplicate<T extends ConceptRef>(title: string, detail: string, open: T[]): T | null {
  const mine = new Set(matchGaps(conceptText(title, detail)).map((g) => g.id));
  if (mine.size === 0) return null;
  return open.find((entry) => matchGaps(conceptText(entry.title, entry.detail ?? "")).some((g) => mine.has(g.id))) ?? null;
}

/**
 * Checks one of her recommendations against the knowledge and returns a plain note that is saved with it.
 * This runs on the server for every recommendation, so it does not depend on her remembering to check.
 */
const BROAD_FEATURES = new Set(["admin_centre", "synthia_hq", "accounts", "profile_settings"]);

export function reviewProposal(title: string, detail: string, live: LiveFacts, rows: CapabilityRow[], deployment: Deployment): string {
  const text = `${title} ${detail}`;
  const gaps = matchGaps(text);
  // Broad containers (the whole Admin Centre, HQ itself, accounts, settings) match almost any sentence, so they add noise, not information.
  const features = matchFeatures(text, 6).filter((f) => !BROAD_FEATURES.has(f.id)).slice(0, 2).map((f) => resolveFeature(f, live, rows, deployment));
  const lines: string[] = [];
  for (const gap of gaps) lines.push(`New feature, does not exist today: ${gap.name}. ${gap.note}`);
  for (const item of features) {
    const where = item.state === "disabled" ? "exists but is switched off" : "already exists";
    lines.push(`Related feature that ${where}: ${item.feature.name}. Check or improve it before building a second one.`);
  }
  if (lines.length === 0) lines.push("Not matched to anything in the platform knowledge, so whether it already exists is unverified.");
  return `Checked against the platform knowledge (version ${REGISTRY_VERSION}): ${lines.join(" ")}`;
}

// ---------------------------------------------------------------------------------------------
// Versions and history
// ---------------------------------------------------------------------------------------------

/** A small stable hash (not for security). It changes whenever the registry changes. */
export function registryHash(): string {
  const input = JSON.stringify({ v: REGISTRY_VERSION, f: FEATURES, g: KNOWN_GAPS });
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

export function featureSnapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const feature of FEATURES) out[feature.id] = feature.status;
  return out;
}

export interface VersionRow {
  commit_sha: string;
  registry_version: string;
  registry_hash: string;
  first_seen_at: string;
  last_seen_at: string;
  feature_snapshot: Record<string, string> | null;
}

export interface SnapshotDiff {
  added: string[];
  removed: string[];
  changed: string[];
}

export function diffSnapshots(previous: Record<string, string>, current: Record<string, string>): SnapshotDiff {
  const added = Object.keys(current).filter((id) => !(id in previous));
  const removed = Object.keys(previous).filter((id) => !(id in current));
  const changed = Object.keys(current).filter((id) => id in previous && previous[id] !== current[id]);
  return { added, removed, changed };
}

function safeWord(value: unknown): string {
  return typeof value === "string" && SAFE_WORD.test(value) ? value : "unknown";
}

/** The most recent recorded production version that is not the one running now. */
export function previousVersion(history: VersionRow[], deployment: Deployment, hash: string): VersionRow | null {
  for (const row of history) {
    if (row.commit_sha === deployment.commit && row.registry_hash === hash) continue;
    return row;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// The block in her prompt
// ---------------------------------------------------------------------------------------------

export interface KnowledgeInput {
  deployment: Deployment;
  live: LiveFacts;
  capabilities: CapabilityRow[];
  history: VersionRow[];
  /** What the owner is talking about: their message and the last couple of turns. */
  topicText: string;
}

function featureLine(item: ResolvedFeature): string {
  const deployed = item.deployed === "yes" ? (item.state === "disabled" ? "in production but switched off" : "live in production") : "deployment not verified";
  const tool = item.hasTool ? "platform setting on, HQ tools: none" : item.toolText === "none" ? "HQ tools: none" : "chat tools only, HQ tools: none";
  return `- ${item.feature.id} | ${item.feature.name} | ${item.state === "disabled" ? "DISABLED" : "implemented"} | ${deployed} | ${tool}`;
}

function featureDetail(item: ResolvedFeature): string {
  const f = item.feature;
  return [
    `* ${f.name} (${f.id})`,
    `  does: ${f.does}`,
    `  where: ${f.where.slice(0, 4).join(", ")}`,
    `  state: ${item.state}${item.stateNote ? ` (${item.stateNote})` : ""}; deployed: ${item.deployed === "yes" ? "yes" : "unverified"}`,
    `  who can use it: ${f.access}`,
    `  limits: ${f.limits}`,
    `  platform settings for it (these describe the platform, they are not powers you hold): ${item.toolText}`,
    "  your tools for it in HQ: none",
  ].join("\n");
}

/** One line per capability row: the live setting, who really runs it, and the fixed fact that HQ has no access. */
export function capabilityLines(rows: CapabilityRow[]): string {
  const known = new Set(CAPABILITY_FACTS.map((fact) => fact.key));
  const seen = rows.map((row) => safeWord(row.key));
  const lines = rows.map((row) => {
    const key = safeWord(row.key);
    const fact = capabilityFact(row.key);
    const setting = `${LEVEL_WORDS[row.level] ?? safeWord(row.level)}; ${row.enabled ? "switched on" : "switched off"}; ${row.implemented ? "built" : "NOT built"}`;
    const who = fact ? fact.who : "Not described in the platform knowledge, so say you cannot verify what it does.";
    return `- ${key} | setting: ${setting} | who really runs it: ${who} | your access from HQ: none`;
  });
  // A fact for a row the database no longer has is still reported, so a missing row is never read as "allowed".
  for (const fact of CAPABILITY_FACTS) if (!seen.includes(fact.key) && known.has(fact.key)) lines.push(`- ${fact.key} | setting: no row in the database right now | your access from HQ: none`);
  return lines.join("\n");
}

export const CAPABILITY_RULES = [
  "A capability row is information about the PLATFORM (an automatic process, a feature inside a person's own chat, or an owner action). It does NOT give you access to anything. A row being on, built or independent is not proof that an action happened or that you can do it.",
  "In HQ you have NO execution tools. You cannot issue warnings, record notices, propose or apply pauses, restrict characters or accounts, ban, delete, read or change reports, escalate, or change policy or settings.",
  "Approving or dismissing a recommendation in HQ only records the owner's decision. It runs nothing and there is no approval in HQ that executes an action.",
  "Describe automatic processes as what the PLATFORM does (\"the platform automatically...\"), never as something you can or will do. Say who really performs each action: the automatic process, the owner in the Admin Centre, or a person in their own chat.",
].join("\n");

export function buildKnowledgeBlock(input: KnowledgeInput): string {
  const { deployment, live, capabilities, history, topicText } = input;
  const hash = registryHash();
  const resolved = resolveAll(live, capabilities, deployment);

  const deploymentLine = deployment.verifiedProduction
    ? `This answer is being produced by a VERIFIED PRODUCTION deployment (commit ${deployment.commitShort}). The features below are in the live application.`
    : `This deployment is NOT verified as production (environment: ${deployment.environment ?? "unknown"}). Say that you cannot confirm what is live. Do not call anything deployed.`;

  const liveFacts = [
    `age and country enforcement: ${live.agePolicyMode ?? "unknown"}`,
    `teen tier: ${live.teenTierEnabled === null ? "unknown" : live.teenTierEnabled ? "on" : "off"}`,
    `billing mode: ${live.billingMode ?? "unknown"}`,
    `image generation: ${live.imageGenerationEnabled === null ? "unknown" : live.imageGenerationEnabled ? "on" : "paused"}`,
    `read aloud speech: ${live.speechConfigured === null ? "unknown" : live.speechConfigured ? "configured" : "not configured"}`,
  ].join("; ");

  const index = resolved.map(featureLine).join("\n");

  const relevant = matchFeatures(topicText, 5).map((f) => resolved.find((r) => r.feature.id === f.id) as ResolvedFeature);
  const relevantGaps = matchGaps(topicText);
  const details = relevant.map(featureDetail).join("\n");

  const gaps = KNOWN_GAPS.map((gap) => `- ${gap.name}: ${gap.note}`).join("\n");

  const caps = capabilityLines(capabilities);

  const previous = previousVersion(history, deployment, hash);
  const changes: string[] = [];
  const latest = CHANGELOG[0];
  if (latest) changes.push(`Latest release notes (version ${latest.version}, ${latest.date}):`, ...latest.summary.map((line) => `- ${line}`));
  if (previous) {
    changes.push(`Previous production version on record: ${safeWord(previous.registry_version)} (commit ${safeWord(previous.commit_sha).slice(0, 7)}, first seen ${safeWord(previous.first_seen_at.slice(0, 10))}).`);
    if (previous.feature_snapshot) {
      const diff = diffSnapshots(previous.feature_snapshot, featureSnapshot());
      const parts = [
        diff.added.length ? `added: ${diff.added.join(", ")}` : "",
        diff.removed.length ? `removed: ${diff.removed.join(", ")}` : "",
        diff.changed.length ? `status changed: ${diff.changed.join(", ")}` : "",
      ].filter(Boolean);
      changes.push(`Feature changes since then: ${parts.length ? parts.join("; ") : "none in the feature list"}.`);
    }
  } else {
    changes.push("No earlier production version is on record yet, so there is nothing to compare with.");
  }
  const older = history.filter((row) => row !== previous).slice(0, 3);
  if (older.length > 0) {
    changes.push(`Older versions seen in production: ${older.map((row) => `${safeWord(row.registry_version)} (${safeWord(row.first_seen_at.slice(0, 10))})`).join(", ")}. These are history, not the current app.`);
  }

  const parts = [
    `PLATFORM KNOWLEDGE (registry version ${REGISTRY_VERSION}, written from the real code)`,
    deploymentLine,
    "Three separate questions, answer each on its own: IMPLEMENTED (exists in the code), DEPLOYED (in the production app, only as verified above), AVAILABLE TO YOU (you have an authorised, working tool). A feature existing says nothing about whether you can use it. In HQ you have no tools at all.",
    `Live switches right now: ${liveFacts}.`,
    "",
    "FEATURE INDEX (id | name | state | deployed | your tool):",
    index,
    "",
    relevant.length > 0 ? `DETAIL for what is being discussed:\n${details}` : "DETAIL: nothing in the feature list matches this message. If the owner asks about a feature that is not in the index or the not built list, say you cannot verify it.",
    relevantGaps.length > 0 ? `\nNOT BUILT items that match this message: ${relevantGaps.map((g) => g.name).join("; ")}.` : "",
    "",
    "NOT BUILT (these do not exist today, so call them new features if you suggest them):",
    gaps,
    "",
    "PLATFORM SAFETY SETTINGS AND AUTOMATIC PROCESSES (live settings, read carefully; this is information about the platform, NOT a list of your powers):",
    CAPABILITY_RULES,
    caps,
    "",
    "DELIBERATE DECISIONS (made by the owner on purpose; never recommend against them, and a recommendation that does is not saved):",
    ...DELIBERATE_DECISIONS.map((d) => `- ${d.statement}`),
    "",
    "WORDS (do not mix these up):",
    ...WORDS.map((w) => `- ${w}`),
    "",
    "WHAT CAN BE DELETED OR REMOVED TODAY (verified, do not mix these up and never claim more):",
    ...REMOVAL_FACTS.map((f) => `- ${f}`),
    "",
    "CASE AND REPORT STATUS WORDS (describe an item by its real status, never as pending or unresolved unless it is open, received or under review):",
    ...Object.entries(STATUS_MEANINGS).map(([status, meaning]) => `- ${status}: ${meaning}`),
    "",
    "WHAT CHANGED:",
    changes.join("\n"),
    "",
    "BEFORE YOU RECOMMEND ANYTHING, check in this order: does it already exist (index above), is it deployed, is it switched on, is the change really needed, do you have the authority and a tool (you do not in HQ, so only the owner or an existing platform process acts), and is there evidence of a real problem in the snapshot. If it exists, recommend checking or improving it, not building a duplicate. If it is in the not built list, say it is a new feature. If you cannot verify, say so. Never state a feature, a setting or a limit that is not written above.",
  ].filter((line) => line !== "");

  const text = parts.join("\n");
  if (text.length <= MAX_BLOCK_CHARS) return text;
  // Over budget: drop the long details first. The index, the not built list and your capabilities always stay.
  const trimmed = parts.filter((line) => !line.startsWith("DETAIL for what is being discussed")).join("\n");
  if (trimmed.length <= MAX_BLOCK_CHARS) return trimmed;
  // Still too long: cut from the middle (the feature index), never the safety rules at the end.
  const tail = parts.slice(parts.findIndex((line) => line.startsWith("PLATFORM SAFETY SETTINGS"))).join("\n");
  return `${parts.slice(0, 2).join("\n")}\n${tail}`.slice(0, MAX_BLOCK_CHARS);
}
