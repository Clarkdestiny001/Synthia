import { useEffect, useState } from "react";
import { conversationRepository } from "../conversation/conversation.repository";
import { SYNTHIA_ID } from "../characters/synthia";
import {
  MAX_REPORT_MESSAGES,
  REPORT_CATEGORIES,
  reportErrorMessage,
  reportReference,
  reportRepository,
  type ReportCategory,
  type ReportableChat,
  type ReportableMessage,
} from "../reports/report.repository";
import { CheckIcon, CloseIcon } from "./icons";

interface ReportFlowProps {
  userId: string;
  /** When given, the report starts on this chat. Otherwise the person picks a chat first. */
  sessionId?: string;
  characterName?: string;
  onClose: () => void;
}

/**
 * The report screen. The person sees exactly which messages will be attached,
 * can untick any of them, and confirms before anything is sent. The server
 * copies the messages itself, so what is saved is what is in the database.
 */
export function ReportFlow({ userId, sessionId: initialSession, characterName: initialName, onClose }: ReportFlowProps) {
  const [chat, setChat] = useState<{ sessionId: string; name: string } | null>(
    initialSession ? { sessionId: initialSession, name: initialName ?? "this character" } : null
  );
  const [chats, setChats] = useState<ReportableChat[] | null>(null);
  const [messages, setMessages] = useState<ReportableMessage[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState<ReportCategory>("inappropriate");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ ref: string; count: number } | null>(null);

  // Step 1 (only when no chat was given): which chat is this about?
  useEffect(() => {
    if (chat) return;
    let cancelled = false;
    reportRepository
      .listReportableChats()
      .then((list) => !cancelled && setChats(list))
      .catch(() => !cancelled && setError("Couldn't load your chats. Close this and try again."));
    return () => {
      cancelled = true;
    };
  }, [chat]);

  // Step 2: load the chat's recent messages. The newest ones start ticked.
  useEffect(() => {
    if (!chat) return;
    let cancelled = false;
    setMessages(null);
    reportRepository
      .listRecentMessages(chat.sessionId)
      .then((list) => {
        if (cancelled) return;
        setMessages(list);
        setSelected(new Set(list.slice(-10).map((message) => message.id)));
      })
      .catch(() => !cancelled && setError("Couldn't load the messages. Close this and try again."));
    return () => {
      cancelled = true;
    };
  }, [chat]);

  function toggle(id: string) {
    setError(null);
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_REPORT_MESSAGES) next.add(id);
      else setError(`You can attach up to ${MAX_REPORT_MESSAGES} messages.`);
      return next;
    });
  }

  async function submit() {
    if (!chat || sending || !confirmed || selected.size === 0) return;
    setSending(true);
    setError(null);
    try {
      const ordered = (messages ?? []).filter((message) => selected.has(message.id)).map((message) => message.id);
      const id = await reportRepository.submit(chat.sessionId, category, reason.trim(), ordered);
      const ref = reportReference(id);
      setDone({ ref, count: ordered.length });
      // Synthia's confirmation is written by the app after the server said yes, never by the AI.
      try {
        const synthia = await conversationRepository.getOrCreateSession(userId, SYNTHIA_ID);
        await conversationRepository.addMessage(
          synthia.id,
          "character",
          `Your report about ${chat.name} was received. Reference ${ref}. It is saved with the ${ordered.length} message${ordered.length === 1 ? "" : "s"} you picked. I can't promise a review or any particular outcome, but it is on record. You can see it any time under Profile, then My reports.`
        );
      } catch {
        // The report itself is saved. The note in the chat is a courtesy.
      }
    } catch (failure) {
      setError(reportErrorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  const canSend = confirmed && selected.size > 0 && !sending;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-black/45" />
      <div
        role="dialog"
        aria-label="Report"
        className="enter-rise relative flex max-h-[92dvh] w-full max-w-xl flex-col gap-3 rounded-t-[1.75rem] border border-b-0 border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-12px_40px_var(--shadow-color)] sm:rounded-b-[1.75rem] sm:border-b"
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold text-text-primary">{done ? "Report received" : chat ? `Report ${chat.name}` : "Report an avatar"}</p>
            {!done && <p className="text-[0.75rem] text-text-tertiary">Reports are saved privately for Synthia's creator, not shown to the avatar.</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full text-text-tertiary active:scale-90">
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        {done && (
          <div className="flex flex-col gap-3 pb-2">
            <p className="text-body text-text-primary">
              Saved. Reference <span className="font-semibold">{done.ref}</span>, with {done.count} message{done.count === 1 ? "" : "s"}.
            </p>
            <p className="text-caption text-text-secondary">
              Nobody has promised a review or an outcome yet. You can follow it under Profile, then My reports.
            </p>
            <button type="button" onClick={onClose} className="rounded-full bg-accent-strong px-5 py-3 text-body font-semibold text-white active:scale-[0.98]">
              Done
            </button>
          </div>
        )}

        {!done && !chat && (
          <div className="flex flex-col gap-2 overflow-y-auto pb-1">
            <p className="text-caption text-text-secondary">Which chat is this about?</p>
            {!chats && !error && <p className="text-caption text-text-tertiary">Loading your chats...</p>}
            {chats && chats.length === 0 && (
              <p className="text-caption text-text-tertiary">You have no chats with avatars yet, so there is nothing to report.</p>
            )}
            {chats?.map((item) => (
              <button
                key={item.sessionId}
                type="button"
                onClick={() => setChat({ sessionId: item.sessionId, name: item.characterName })}
                className="rounded-2xl border border-[var(--glass-1-border)] bg-[var(--glass-1-bg)] px-4 py-3 text-left text-body text-text-primary active:scale-[0.98]"
              >
                {item.characterName}
              </button>
            ))}
          </div>
        )}

        {!done && chat && (
          <div className="flex min-h-0 flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {REPORT_CATEGORIES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={category === item.value}
                  onClick={() => setCategory(item.value)}
                  className={`rounded-full border px-3 py-1.5 text-[0.8rem] font-medium active:scale-95 ${
                    category === item.value
                      ? "border-accent bg-accent-strong text-white"
                      : "border-[var(--glass-1-border)] text-text-secondary"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={reason}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
              placeholder="What happened? (optional)"
              aria-label="What happened"
              className="resize-none rounded-2xl border border-[var(--glass-1-border)] bg-transparent px-3 py-2 text-[1rem] text-text-primary placeholder:text-text-tertiary focus:outline-none"
            />

            <div className="flex items-center justify-between px-1">
              <p className="text-[0.75rem] font-semibold uppercase tracking-wide text-text-tertiary">Messages to attach</p>
              <p className="text-caption text-text-secondary">
                {selected.size} of {MAX_REPORT_MESSAGES}
              </p>
            </div>

            <div className="min-h-[8rem] flex-1 overflow-y-auto rounded-2xl border border-[var(--glass-1-border)]">
              {!messages && !error && <p className="p-3 text-caption text-text-tertiary">Loading messages...</p>}
              {messages && messages.length === 0 && <p className="p-3 text-caption text-text-tertiary">This chat has no messages.</p>}
              {messages?.map((message) => {
                const on = selected.has(message.id);
                return (
                  <button
                    key={message.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(message.id)}
                    className="flex w-full items-start gap-3 border-b border-[var(--glass-1-border)] px-3 py-2.5 text-left last:border-b-0 active:bg-[var(--glass-1-bg)]"
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        on ? "border-accent bg-accent-strong text-white" : "border-[var(--glass-1-border)]"
                      }`}
                    >
                      {on && <CheckIcon className="h-3 w-3" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.7rem] font-semibold uppercase tracking-wide text-text-tertiary">
                        {message.role === "user" ? "You" : chat.name}
                      </span>
                      <span className="block whitespace-pre-wrap break-words text-caption text-text-primary">{message.content || "(attachment only)"}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              role="checkbox"
              aria-checked={confirmed}
              onClick={() => setConfirmed((value) => !value)}
              className="flex items-start gap-3 px-1 text-left"
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                  confirmed ? "border-accent bg-accent-strong text-white" : "border-[var(--glass-1-border)]"
                }`}
              >
                {confirmed && <CheckIcon className="h-3 w-3" />}
              </span>
              <span className="text-caption text-text-secondary">
                I have checked these messages and I want to send this report. A copy of exactly these messages will be saved with it.
              </span>
            </button>

            {error && <p role="alert" className="px-1 text-caption text-coral">{error}</p>}

            <button
              type="button"
              onClick={() => void submit()}
              disabled={!canSend}
              className="rounded-full bg-accent-strong px-5 py-3 text-body font-semibold text-white transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40"
            >
              {sending ? "Sending..." : "Send report"}
            </button>
          </div>
        )}

        {!done && !chat && error && <p role="alert" className="px-1 text-caption text-coral">{error}</p>}
      </div>
    </div>
  );
}
