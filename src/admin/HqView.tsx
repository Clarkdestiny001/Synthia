import { useCallback, useEffect, useRef, useState } from "react";
import { SendIcon } from "../components/icons";
import { hqRepository, type HqMessage, type HqProposal, type HqSendError, type HqThread } from "./hq.repository";
import { formatWhen } from "./adminText";
import { Muted, SmallButton } from "./adminUi";

const MAX_CHARS = 4000;

const SEND_ERRORS: Record<HqSendError, string> = {
  forbidden: "Only the platform owner can use Synthia HQ. Sign in again if this looks wrong.",
  too_long: "That message is too long. Please shorten it.",
  ai_unavailable: "Synthia could not answer right now. Your message is saved. Try sending again in a moment.",
  network: "Could not reach the server. Check your connection and try again.",
  failed: "Something went wrong. Please try again.",
};

/** Synthia HQ: a private chat between the platform owner and Synthia. Compact, phone first. */
export function HqView() {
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
    setShowHistory(false);
    setError(null);
    try {
      setMessages(await hqRepository.listMessages(id));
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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          aria-expanded={showHistory}
          className="min-h-[2.5rem] min-w-0 flex-1 truncate rounded-full bg-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] px-3.5 text-start text-[0.9rem] font-semibold text-text-primary active:scale-[0.99]"
        >
          {active ? active.title : "New discussion"}
        </button>
        <button type="button" onClick={startNew} disabled={Boolean(pending)} className="min-h-[2.5rem] rounded-full bg-accent-strong px-3.5 text-[0.9rem] font-semibold text-white disabled:opacity-40 active:scale-95">
          New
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

      <div className="flex min-h-[40vh] flex-col gap-2" aria-live="polite">
        {messages.length === 0 && !pending && (
          <div className="flex flex-col gap-1 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3.5 py-3">
            <p className="text-body font-semibold text-text-primary">Synthia HQ</p>
            <p className="text-[0.85rem] leading-snug text-text-secondary">
              A private chat with Synthia about running the platform. She can talk about what she can see (reports, cases, safety, usage) and make recommendations. She cannot change anything from here.
            </p>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} role={m.role} text={m.content} />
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
              {p.detail && <p className="whitespace-pre-wrap break-words text-[0.85rem] leading-snug text-text-secondary">{p.detail}</p>}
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
        className="sticky bottom-2 flex items-end gap-2 rounded-3xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] p-1.5 shadow-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={1}
          maxLength={MAX_CHARS + 200}
          placeholder="Talk to Synthia..."
          aria-label="Message to Synthia"
          className="max-h-32 min-h-[2.75rem] flex-1 resize-none bg-transparent px-3 py-2.5 text-body text-text-primary outline-none placeholder:text-text-tertiary"
        />
        <button
          type="submit"
          disabled={!draft.trim() || Boolean(pending)}
          aria-label="Send"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-strong text-white transition active:scale-95 disabled:opacity-40"
        >
          <SendIcon className="h-5 w-5" />
        </button>
      </form>
    </div>
  );
}

function Bubble({ role, text }: { role: "owner" | "synthia"; text: string }) {
  const mine = role === "owner";
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <p
        className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-body leading-snug ${
          mine ? "bg-accent-strong text-white" : "border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] text-text-primary"
        }`}
      >
        {text}
      </p>
    </div>
  );
}
