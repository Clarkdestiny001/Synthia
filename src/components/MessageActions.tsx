import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon, PlayIcon, RetryIcon, ShareIcon, StopIcon, ThumbDownIcon, ThumbUpIcon } from "./icons";
import type { Message, MessageFeedback } from "../conversation/conversation.model";
import { copyToClipboard, shareText } from "../lib/share";

/* ---------------------------------------------------------------------------
 * The action row shown under every character reply.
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
    <button
      type="button"
      onClick={handleClick}
      aria-label={label}
      title={label}
      className={`flex h-8 w-8 items-center justify-center rounded-full transition duration-fast ease-out active:scale-90 ${
        active ? "text-accent-strong" : "text-text-tertiary hover:text-text-primary"
      } ${go ? "ic-go" : ""}`}
    >
      {children}
    </button>
  );
}

interface MessageActionsProps {
  message: Message;
  characterName: string;
  /** False when the device has no speech support. */
  canSpeak: boolean;
  isSpeaking: boolean;
  /** True only for the latest reply, and only when there is a message to answer again. */
  canRetry: boolean;
  onSpeak: () => void;
  onFeedback: (value: MessageFeedback | null) => void;
  onRetry: () => void;
}

export function MessageActions({
  message,
  characterName,
  canSpeak,
  isSpeaking,
  canRetry,
  onSpeak,
  onFeedback,
  onRetry,
}: MessageActionsProps) {
  // Briefly swaps the icon for a check mark after Copy or Share-by-copying.
  const [justCopied, setJustCopied] = useState(false);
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
    if (await copyToClipboard(message.content)) flashCopied();
  }

  async function handleShare() {
    const outcome = await shareText(`${message.content}\n\n${characterName} on Synthia`, characterName);
    if (outcome === "copied") flashCopied();
  }

  const liked = message.feedback === "like";
  const disliked = message.feedback === "dislike";

  return (
    <div className="-ml-1 mt-1 flex items-center gap-0.5 pl-3" role="group" aria-label="Reply actions">
      <ActionButton label={justCopied ? "Copied" : "Copy"} onClick={handleCopy} active={justCopied}>
        {justCopied ? <CheckIcon className="h-[1.1rem] w-[1.1rem]" /> : <CopyIcon className="h-[1.1rem] w-[1.1rem]" />}
      </ActionButton>

      {canSpeak && (
        <ActionButton label={isSpeaking ? "Stop" : "Play"} onClick={onSpeak} active={isSpeaking}>
          {isSpeaking ? <StopIcon className="h-[1.1rem] w-[1.1rem]" /> : <PlayIcon className="h-[1.1rem] w-[1.1rem]" />}
        </ActionButton>
      )}

      <ActionButton label={liked ? "Remove like" : "Like"} onClick={() => onFeedback(liked ? null : "like")} active={liked}>
        <ThumbUpIcon className="h-[1.1rem] w-[1.1rem]" filled={liked} />
      </ActionButton>

      <ActionButton
        label={disliked ? "Remove dislike" : "Dislike"}
        onClick={() => onFeedback(disliked ? null : "dislike")}
        active={disliked}
      >
        <ThumbDownIcon className="h-[1.1rem] w-[1.1rem]" filled={disliked} />
      </ActionButton>

      <ActionButton label="Share" onClick={handleShare}>
        <ShareIcon className="h-[1.1rem] w-[1.1rem]" />
      </ActionButton>

      {canRetry && (
        <ActionButton label="Try again" onClick={onRetry}>
          <RetryIcon className="h-[1.1rem] w-[1.1rem]" />
        </ActionButton>
      )}
    </div>
  );
}
