import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRightIcon, PlusIcon } from "../components/icons";
import { hqRepository, type HqMessage, type HqProposal, type HqSendError, type HqSyncInfo, type HqThread } from "./hq.repository";
import { formatWhen } from "./adminText";
import { Muted, SmallButton } from "./adminUi";
import { HqText } from "./hqText";
import { proposalBasis, proposalBody, proposalCheckState } from "./proposalCheck";
import { hqGreeting, newGreetingSeed, shouldShowGreeting } from "./hqGreeting";
import { findHqShortcuts, shortcutLabel, type HqShortcut } from "./hqShortcuts";

const MAX_CHARS = 4000;
const SYNTHIA_PICTURE = "/synthia-service.webp";

const SEND_ERRORS: Record<HqSendError, string> = {
  forbidden: "Only the platform owner can use Synthia HQ. Sign in again if this looks wrong.",
  too_long: "That message is too long. Please shorten it.",
  ai_unavailable: "Synthia could not answer right now. Your message is saved. Try sending again in a moment.",
  network: "Could not reach the server. Check your connection and try again.",
  failed: "Something went wrong. Please try again.",
};

/** Where the shortcut buttons can take the owner. All optional, so the chat also works on its own. */
export interface HqNavigation {
  caseIds: string[];
  reportIds: string[];
  onOpenCase: (id: string) => void;
  onOpenReport: (id: string) => void;
  onOpenCharacters: () => void;
}

/** Synthia HQ: a private chat between the platform owner and Synthia. Compact, phone first. */
export function HqView({ navigation }: { navigation?: HqNavigation } = {}) {
  const [threads, setThreads] = useState<HqThread[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<HqMessage[]>([]);
  const [proposals, setProposals] = useState<HqProposal[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [version, setVersion] = useState<HqSyncInfo | null>(null);
  // The greeting belongs to a new discussion only. The seed is fixed for that discussion so the line never changes.
  const [greetSeed, setGreetSeed] = useState(newGreetingSeed);
  const [greetedId, setGreetedId] = useState<string | null>(null);
  // The discussion whose messages have finished loading. Until then its (still empty) message list means nothing.
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Grow the text box as the message gets longer, like the normal chat.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [draft]);
  const endRef = useRef<HTMLDivElement | null>(null);

  const refreshProposals = useCallback(async () => {
    try {
      setProposals(await hqRepository.listOpenProposals());
    } catch {
      // The chat still works. The list just keeps what it had.
    }
  }, []);

  const openThread = useCallback(async (id: string) => {
    setActiveId(id);
    setGreetedId(null);
    setLoadedId(null);
    setMessages([]);
    setShowHistory(false);
    setError(null);
    try {
      setMessages(await hqRepository.listMessages(id));
      setLoadedId(id);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const list = await hqRepository.listThreads();
        if (!alive) return;
        setThreads(list);
        const latest = list.find((t) => !t.archivedAt);
        if (latest) await openThread(latest.id);
        await refreshProposals();
      } catch {
        if (alive) {
          setThreads([]);
          setLoadFailed(true);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [openThread, refreshProposals]);

  useEffect(() => {
    let alive = true;
    void hqRepository.sync().then((info) => {
      if (alive) setVersion(info);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, pending]);

  const reloadThreads = async () => {
    try {
      setThreads(await hqRepository.listThreads());
    } catch {
      // keep the old list
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || pending) return;
    if (text.length > MAX_CHARS) {
      setError(SEND_ERRORS.too_long);
      return;
    }
    setError(null);
    setPending(text);
    setDraft("");
    let threadId = activeId;
    try {
      if (!threadId) {
        threadId = await hqRepository.newThread(text.slice(0, 60));
        setActiveId(threadId);
        setGreetedId(threadId);
        setLoadedId(threadId);
      }
    } catch {
      setPending(null);
      setDraft(text);
      setError(SEND_ERRORS.failed);
      return;
    }
    const result = await hqRepository.send(threadId, text);
    try {
      setMessages(await hqRepository.listMessages(threadId));
    } catch {
      // the next open will load it
    }
    setPending(null);
    if (!result.ok) setError(SEND_ERRORS[result.error]);
    await Promise.all([refreshProposals(), reloadThreads()]);
  };

  const startNew = () => {
    if (pending) return;
    setActiveId(null);
    setGreetedId(null);
    setLoadedId(null);
    setGreetSeed(newGreetingSeed());
    setMessages([]);
    setShowHistory(false);
    setError(null);
  };

  const archive = async (thread: HqThread) => {
    try {
      await hqRepository.setArchived(thread.id, !thread.archivedAt);
      await reloadThreads();
    } catch {
      setError(SEND_ERRORS.failed);
    }
  };

  const decide = async (proposal: HqProposal, decision: "approved" | "dismissed") => {
    try {
      await hqRepository.decide(proposal.id, decision);
      setProposals((current) => current.filter((p) => p.id !== proposal.id));
    } catch {
      setError(SEND_ERRORS.failed);
    }
  };

  if (!threads) return <p className="text-body text-text-secondary">Loading...</p>;

  const active = threads.find((t) => t.id === activeId) ?? null;
  const visible = threads.filter((t) => showArchived || !t.archivedAt);
  const threadProposals = proposals.filter((p) => p.threadId === activeId);
  const showGreeting = shouldShowGreeting({ activeId, greetedId, ready: true });
  // The intro card only shows once we know the discussion really is empty, never while an existing one is loading.
  const showIntro = messages.length === 0 && !pending && (activeId === null || loadedId === activeId);

  return (
    <div className="-mb-8 flex min-h-[calc(100dvh-11.5rem)] flex-col gap-3">
      <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--glass-1-border)] bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] px-2.5 py-2 shadow-sm">
        <button
          type="button"
          onClick={startNew}
          disabled={Boolean(pending)}
          aria-label="Start a new discussion"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-accent-strong shadow-sm transition active:scale-95 disabled:opacity-40"
        >
          <PlusIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          aria-expanded={showHistory}
          className="flex min-h-[2.5rem] min-w-0 flex-1 items-center gap-2 text-start active:opacity-80"
        >
          <span className="min-w-0 flex-1 truncate text-[1rem] font-semibold text-text-primary">{active ? active.title : "New discussion"}</span>
          <ChevronRightIcon className={`h-4 w-4 shrink-0 text-text-secondary transition-transform ${showHistory ? "rotate-90" : ""}`} />
        </button>
      </div>

      {showHistory && (
        <div className="flex flex-col gap-1 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-2">
          {visible.length === 0 && <Muted>No earlier discussions yet.</Muted>}
          {visible.map((thread) => (
            <div key={thread.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void openThread(thread.id)}
                className={`flex min-h-[2.75rem] min-w-0 flex-1 flex-col items-start justify-center rounded-xl px-2.5 text-start active:scale-[0.99] ${thread.id === activeId ? "bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]" : ""}`}
              >
                <span className="w-full truncate text-[0.9rem] font-medium text-text-primary">{thread.title}</span>
                <span className="text-[0.72rem] text-text-tertiary">{formatWhen(thread.updatedAt)}{thread.archivedAt ? " (archived)" : ""}</span>
              </button>
              <button type="button" onClick={() => void archive(thread)} className="min-h-[2.5rem] rounded-full px-2.5 text-[0.8rem] font-medium text-text-secondary active:scale-95">
                {thread.archivedAt ? "Restore" : "Archive"}
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="min-h-[2.25rem] self-start rounded-full px-2.5 text-[0.8rem] font-medium text-accent">
            {showArchived ? "Hide archived" : "Show archived"}
          </button>
        </div>
      )}

      {loadFailed && <Muted>Could not load this discussion. Check your connection and reopen it.</Muted>}

      <div className="flex flex-1 flex-col gap-2" aria-live="polite">
        {showIntro && (
          <div className="flex items-start gap-3.5 rounded-3xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3.5 py-3.5 shadow-sm">
            <SynthiaFace className="h-14 w-14" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-[1.15rem] font-semibold leading-tight text-text-primary">Synthia HQ</p>
              <p className="text-[0.85rem] leading-snug text-text-secondary">
                A private chat with Synthia about running the platform. She can talk about what she can see (reports, cases, safety, usage) and make recommendations. She cannot change anything from here.
              </p>
              {version && (
                <p className="text-[0.72rem] text-text-tertiary">
                  {version.verified
                    ? `Knowledge version ${version.version}, live production build ${version.commit ?? ""}`
                    : `Knowledge version ${version.version}. This build is not verified as production, so she cannot confirm what is live.`}
                </p>
              )}
            </div>
          </div>
        )}
        {showGreeting && <Bubble role="synthia" text={hqGreeting(greetSeed)} />}
        {messages.map((m) => (
          <div key={m.id} className="flex flex-col gap-1.5">
            <Bubble role={m.role} text={m.content} />
            {m.role === "synthia" && navigation && <Shortcuts text={m.content} navigation={navigation} />}
          </div>
        ))}
        {pending && <Bubble role="owner" text={pending} />}
        {pending && <p className="px-1 text-[0.82rem] text-text-tertiary">Synthia is thinking...</p>}
        <div ref={endRef} />
      </div>

      {threadProposals.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="px-1 text-[0.72rem] font-semibold uppercase tracking-wider text-text-tertiary">Her recommendations</p>
          {threadProposals.map((p) => (
            <div key={p.id} className="flex flex-col gap-1.5 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3.5 py-3">
              <p className="text-[0.9rem] font-semibold text-text-primary">{p.title}</p>
              {proposalCheckState(p.detail).checked ? (
                <p className="text-[0.72rem] font-medium text-accent">Checked against the platform knowledge (version {proposalCheckState(p.detail).version})</p>
              ) : (
                <p className="text-[0.72rem] font-medium text-text-tertiary">Not checked: made before the platform knowledge check existed. Treat it with care.</p>
              )}
              <BasisLine detail={p.detail} />
              {p.detail && (
                <div className="break-words text-[0.85rem] leading-relaxed text-text-secondary">
                  <HqText text={proposalBody(p.detail)} />
                </div>
              )}
              <p className="text-[0.72rem] text-text-tertiary">Approving only records your decision. It does not run anything.</p>
              <div className="flex gap-2">
                <SmallButton onClick={() => void decide(p, "dismissed")}>Dismiss</SmallButton>
                <SmallButton tone="accent" onClick={() => void decide(p, "approved")}>
                  Approve
                </SmallButton>
              </div>
            </div>
          ))}
        </div>
      )}
      {proposals.length > threadProposals.length && <Muted>{proposals.length - threadProposals.length} more recommendation(s) are waiting in other discussions.</Muted>}

      {error && (
        <p role="alert" className="px-1 text-[0.85rem] text-coral">
          {error}
        </p>
      )}

      <form
        className="sticky bottom-3 mt-auto flex items-end gap-2 rounded-[1.75rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-1.5 shadow-sm focus-within:border-[color-mix(in_srgb,var(--accent)_55%,transparent)]"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          ref={boxRef}
          dir="auto"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={1}
          maxLength={MAX_CHARS + 200}
          placeholder="Talk to Synthia..."
          aria-label="Message to Synthia"
          className="max-h-36 min-w-0 flex-1 resize-none bg-transparent px-3 py-2.5 text-[1rem] leading-snug text-text-primary shadow-none outline-none placeholder:text-text-tertiary focus:outline-none focus-visible:outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim() || Boolean(pending)}
          aria-label="Send"
          className="flex h-11 w-12 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,var(--accent),var(--accent-strong))] text-white shadow-sm transition active:scale-95 disabled:opacity-40"
        >
          <PaperPlane className="h-5 w-5" />
        </button>
      </form>
    </div>
  );
}

function Shortcuts({ text, navigation }: { text: string; navigation: HqNavigation }) {
  const shortcuts = findHqShortcuts(text, { caseIds: navigation.caseIds, reportIds: navigation.reportIds });
  if (shortcuts.length === 0) return null;
  const go = (shortcut: HqShortcut) => {
    if (shortcut.kind === "case") navigation.onOpenCase(shortcut.id);
    else if (shortcut.kind === "report") navigation.onOpenReport(shortcut.id);
    else navigation.onOpenCharacters();
  };
  return (
    <div className="flex flex-wrap gap-1.5 ps-9" aria-label="Shortcuts">
      {shortcuts.map((shortcut) => (
        <button
          key={shortcut.kind === "characters" ? "characters" : `${shortcut.kind}-${shortcut.id}`}
          type="button"
          onClick={() => go(shortcut)}
          className="flex min-h-[2.5rem] items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] px-3.5 text-[0.82rem] font-semibold text-accent-strong transition active:scale-95"
        >
          {shortcutLabel(shortcut)}
          <ChevronRightIcon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}

const BASIS_TONE: Record<string, string> = {
  confirmed: "bg-coral/15 text-coral",
  improvement: "bg-accent/15 text-accent",
  needs_info: "bg-[var(--bg-base)] text-text-secondary",
  unstated: "bg-[var(--bg-base)] text-text-tertiary",
};

function BasisLine({ detail }: { detail: string }) {
  const basis = proposalBasis(detail);
  if (basis.kind === "unstated") return null;
  return (
    <div className="flex flex-col gap-1">
      <span className={`w-fit rounded-full px-2.5 py-0.5 text-[0.72rem] font-semibold ${BASIS_TONE[basis.kind]}`}>{basis.label}</span>
      <p className="text-[0.8rem] leading-snug text-text-secondary">{basis.evidence ? `Evidence: ${basis.evidence}` : "Evidence: none given."}</p>
      {basis.serverNote && <p className="text-[0.78rem] leading-snug text-text-tertiary">{basis.serverNote}</p>}
    </div>
  );
}

function SynthiaFace({ className = "" }: { className?: string }) {
  return <img src={SYNTHIA_PICTURE} alt="Synthia" className={`shrink-0 rounded-full object-cover ring-2 ring-white/70 ${className}`} />;
}

function PaperPlane({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M21 3 10 14" />
      <path d="m21 3-7 18-4-7-7-4 18-7Z" />
    </svg>
  );
}

function Bubble({ role, text }: { role: "owner" | "synthia"; text: string }) {
  const mine = role === "owner";
  return (
    <div className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
      {!mine && <SynthiaFace className="h-7 w-7" />}
      <div
        className={`min-w-0 break-words rounded-2xl px-4 py-3 text-[0.95rem] leading-relaxed ${
          mine ? "max-w-[85%] bg-accent-strong text-white" : "max-w-[92%] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] text-text-primary"
        }`}
      >
        <HqText text={text} tone={mine ? "light" : "dark"} />
      </div>
    </div>
  );
}
