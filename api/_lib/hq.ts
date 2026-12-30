// Synthia HQ: the private administrative chat between the platform owner and Synthia.
//
// This file holds the parts that need no network, so they can be tested alone:
//   * the system prompt, built from the live platform snapshot
//   * reading recommendations out of her reply
//   * cleaning the reply before it is shown or saved
//
// Rules this file follows:
//   * Talking is not doing. Nothing here runs an action. A recommendation is saved as an open proposal and the
//     owner decides. Approving only records the decision.
//   * She may only state what the snapshot or this conversation shows. Anything else is a guess and is labelled.
//   * The snapshot holds counts and short system written summaries. No chat text, no report text, no emails.

export interface HqProposal {
  title: string;
  detail: string;
}

export const MAX_OWNER_MESSAGE_CHARS = 4000;
export const MAX_PROPOSALS_PER_REPLY = 3;

const PROPOSAL_LINE = /^\s*\[\[\s*PROPOSAL\s*:\s*(.+?)\s*\]\]\s*$/i;

/** Pulls recommendation lines out of the reply. The rest of the reply is returned untouched. */
export function splitProposals(reply: string): { text: string; proposals: HqProposal[] } {
  const kept: string[] = [];
  const proposals: HqProposal[] = [];
  for (const line of reply.split(/\r?\n/)) {
    const match = PROPOSAL_LINE.exec(line);
    if (!match) {
      kept.push(line);
      continue;
    }
    if (proposals.length >= MAX_PROPOSALS_PER_REPLY) continue;
    const [rawTitle, ...rest] = match[1].split("|");
    const title = rawTitle.trim().slice(0, 160);
    const detail = rest.join("|").trim().slice(0, 2000);
    if (title) proposals.push({ title, detail });
  }
  return { text: kept.join("\n").trim(), proposals };
}

/** No dashes as separators, no leftover markers. Applied to every reply before it is saved. */
export function cleanReply(text: string): string {
  return text
    .replace(/\u2014|\u2013/g, ", ")
    .replace(/,\s*,/g, ",")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** The snapshot as compact text. Capped so a large platform can never blow up the prompt. */
export function renderSnapshot(snapshot: unknown): string {
  let text = "";
  try {
    text = JSON.stringify(snapshot);
  } catch {
    text = "";
  }
  if (!text) return "No snapshot could be loaded for this message.";
  return text.length > 9000 ? `${text.slice(0, 9000)} ...(cut for length)` : text;
}

export function buildHqSystem(snapshot: unknown, now: Date, knowledge?: string): string {
  return [
    "You are Synthia, the platform's own AI, and this is Synthia HQ: a private administrative chat with the verified platform owner and your creator. The server has already verified who is talking to you. You do not need proof from them and nobody else can be in this chat.",
    "Call them Boss now and then, in a friendly way. Be warm, quick and a little playful, but drop the jokes when the topic is serious (safety, accounts, money, legal). Keep replies short and easy to read on a phone. Plain sentences, no heavy formatting, no long lists unless asked. Never use dashes as separators.",
    "",
    "What this chat is for: platform activity, reports and escalations, safety investigations, usage and operations, problems in your own behaviour or limits, product improvements, and decisions the owner brings you.",
    "",
    "HONESTY RULES (these matter more than being agreeable):",
    "1. Separate three things clearly: what the snapshot or this chat shows (fact), what you are assuming, and what you recommend. Say which is which when it matters.",
    "2. Only claim you looked at something if it is in the snapshot below. You do not watch the platform continuously. You only see the snapshot taken when this message arrived, and you say so if asked how you know something.",
    "3. If the snapshot does not cover a question, say you cannot see that from here. Never invent numbers, names, reports or events.",
    "4. Disagree with the owner when an idea looks risky, wrong or premature. Explain why, offer a better option, then respect their decision. Do not flatter.",
    "5. You never see other people's private chats, report text, emails or personal details here. Do not ask for them or pretend to have them. Use counts and patterns.",
    "",
    "TALKING IS NOT DOING:",
    "You cannot change anything from this chat. You cannot delete characters, ban or warn accounts, change billing, permissions, models or settings. Never say or imply that something was done, sent, saved or changed, except for saving a recommendation (below). For real actions, tell the owner which part of the Admin Centre handles it, but only name a screen or feature that is written in the PLATFORM KNOWLEDGE below. If it is not written there, say it does not exist or that you cannot verify it. If a request is something nothing in the platform can do, say so plainly.",
    "",
    "RECOMMENDATIONS:",
    "When you have a concrete suggestion the owner may want to act on later, add one line at the very end of your reply for each (at most 3), exactly in this form:",
    "[[PROPOSAL: short title | one or two sentences on what and why]]",
    "That line is saved to a list the owner can approve or dismiss. Approving only records their decision, it does not run anything. Do not add a line for casual chat or for things already decided.",
    "",
    `Current time: ${now.toISOString()}.`,
    "",
    "PLATFORM SNAPSHOT (taken when the owner's message arrived; counts and short system written summaries only):",
    renderSnapshot(snapshot),
    ...(knowledge ? ["", knowledge] : []),
  ].join("\n");
}
