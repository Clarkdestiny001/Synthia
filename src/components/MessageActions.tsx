import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon, GlobeIcon, PlayIcon, RetryIcon, ShareIcon, StopIcon, ThumbDownIcon, ThumbUpIcon } from "./icons";
import type { Message, MessageFeedback } from "../conversation/conversation.model";
import { copyToClipboard, shareText } from "../lib/share";
import { createPortal } from "react-dom";
import { useT } from "../i18n";
import { splitSources } from "../lib/replySources";
import { SourcesSheet } from "./SourcesSheet";

/* ---------------------------------------------------------------------------
 * The action row under every character reply: Copy, Read aloud, Like, Dislike,
 * Share, Try again. Small outlined round buttons, close together. Each button
 * keeps a 36 by 34 pt tap area even though the visible circle is 28 pt.
 * ------------------------------------------------------------------------- */

interface ActionButtonProps {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: ReactNode;
}

function ActionButton({ label, onClick, active, children }: ActionButtonProps) {
  // A tap plays the icon's little animation for a moment.
  const [go, setGo] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  function handleClick() {
    setGo(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setGo(false), 700);
    onClick();
  }

  return (
    <button type="button" onClick={handleClick} aria-label={label} title={label} aria-pressed={active ? true : undefined} className="chat-action">
      <span className={go ? "ic-go" : ""}>{children}</span>
    </button>
  );
}

interface MessageActionsProps {
  message: Message;
  characterName: string;
  /** False when the device has no speech support. */
  canSpeak: boolean;
  isSpeaking: boolean;
  /** A short message when reading this reply aloud failed. Shown quietly beside the buttons with a retry. */
  speakError?: string | null;
  /** True only for the latest reply, and only when there is a message to answer again. */
  canRetry: boolean;
  onSpeak: () => void;
  onFeedback: (value: MessageFeedback | null) => void;
  onRetry: () => void;
}

const ICON = "h-[0.95rem] w-[0.95rem]";

export function MessageActions({
  message,
  characterName,
  canSpeak,
  isSpeaking,
  speakError,
  canRetry,
  onSpeak,
  onFeedback,
  onRetry,
}: MessageActionsProps) {
  const { t } = useT();
  // Briefly swaps the icon for a check mark after Copy or Share-by-copying.
  const [justCopied, setJustCopied] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  // Copy and Share carry the answer only. The sources open from their own button.
  const { body, sources } = useMemo(() => splitSources(message.content), [message.content]);
  const resetTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    },
    []
  );

  function flashCopied() {
    setJustCopied(true);
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => setJustCopied(false), 1600);
  }

  async function handleCopy() {
    if (await copyToClipboard(body)) flashCopied();
  }

  async function handleShare() {
    const outcome = await shareText(`${body}\n\n${t("chat.action.shareSuffix", { name: characterName })}`, characterName);
    if (outcome === "copied") flashCopied();
  }

  const liked = message.feedback === "like";
  const disliked = message.feedback === "dislike";
  const hasText = message.content.trim().length > 0;

  return (
    <div className="mt-0.5 flex flex-wrap items-center" role="group" aria-label={t("chat.action.group")}>
      {hasText && (
        <ActionButton label={justCopied ? t("common.copied") : t("common.copy")} onClick={handleCopy} active={justCopied}>
          {justCopied ? <CheckIcon className={ICON} /> : <CopyIcon className={ICON} />}
        </ActionButton>
      )}

      {canSpeak && hasText && (
        <ActionButton label={isSpeaking ? t("chat.action.stop") : t("chat.action.readAloud")} onClick={onSpeak} active={isSpeaking}>
          {isSpeaking ? <StopIcon className={ICON} /> : <PlayIcon className={ICON} />}
        </ActionButton>
      )}

      <ActionButton label={liked ? t("chat.action.removeLike") : t("chat.action.like")} onClick={() => onFeedback(liked ? null : "like")} active={liked}>
        <ThumbUpIcon className={ICON} filled={liked} />
      </ActionButton>

      <ActionButton label={disliked ? t("chat.action.removeDislike") : t("chat.action.dislike")} onClick={() => onFeedback(disliked ? null : "dislike")} active={disliked}>
        <ThumbDownIcon className={ICON} filled={disliked} />
      </ActionButton>

      {hasText && (
        <ActionButton label={t("common.share")} onClick={handleShare}>
          <ShareIcon className={ICON} />
        </ActionButton>
      )}

      {canRetry && (
        <ActionButton label={t("common.retry")} onClick={onRetry}>
          <RetryIcon className={ICON} />
        </ActionButton>
      )}

      {sources.length > 0 && (
        <button
          type="button"
          onClick={() => setSourcesOpen(true)}
          aria-label={t("chat.sources")}
          data-testid="sources-button"
          className="ms-1 flex h-7 items-center gap-1.5 rounded-full border border-[var(--glass-1-border)] px-2.5 text-[0.72rem] font-semibold text-text-secondary active:scale-95"
        >
          <GlobeIcon className="h-3.5 w-3.5" />
          {t("chat.sources")}
        </button>
      )}

      {sourcesOpen && createPortal(<SourcesSheet sources={sources} onClose={() => setSourcesOpen(false)} />, document.body)}

      {speakError && (
        <span role="alert" className="ms-1.5 flex items-center gap-1.5 text-[0.72rem] text-coral">
          {speakError}
          <button type="button" onClick={onSpeak} className="font-semibold underline">
            {t("common.retry")}
          </button>
        </span>
      )}
    </div>
  );
}
