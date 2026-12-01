import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Message, MessageFeedback } from "../conversation/conversation.model";
import { copyToClipboard, shareText } from "../lib/share";

/* ---------------------------------------------------------------------------
 * Icons. Same line style as the rest of the app (24px grid, 1.8 stroke).
 * ------------------------------------------------------------------------- */

interface IconProps {
  className?: string;
  filled?: boolean;
}

function Svg({ className, filled, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function SpeakerIcon({ className, muted }: { className?: string; muted?: boolean }) {
  return (
    <Svg className={className}>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" />
      {muted ? (
        <path d="M16 9.5l5 5M21 9.5l-5 5" />
      ) : (
        <>
          <path d="M15.5 9a4 4 0 010 6" />
          <path d="M18 6.5a7.5 7.5 0 010 11" />
        </>
      )}
    </Svg>
  );
}

function CopyIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 012-2h9" />
    </Svg>
  );
}

function CheckIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

function ShareIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8" />
      <path d="M16 6l-4-4-4 4" />
      <path d="M12 2v13" />
    </Svg>
  );
}

function ThumbUpIcon({ className, filled }: IconProps) {
  return (
    <Svg className={className} filled={filled}>
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 011.92 2.56l-2.33 8A2 2 0 0117.5 22H4a2 2 0 01-2-2v-8a2 2 0 012-2h2.76a2 2 0 001.79-1.11L12 2a3.13 3.13 0 013 3.88z" />
    </Svg>
  );
}

function ThumbDownIcon({ className, filled }: IconProps) {
  return (
    <Svg className={className} filled={filled}>
      <path d="M17 14V2" />
      <path d="M9 18.12 10 14H4.17a2 2 0 01-1.92-2.56l2.33-8A2 2 0 016.5 2H20a2 2 0 012 2v8a2 2 0 01-2 2h-2.76a2 2 0 00-1.79 1.11L12 22a3.13 3.13 0 01-3-3.88z" />
    </Svg>
  );
}

function RetryIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M21 12a9 9 0 11-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </Svg>
  );
}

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
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-8 w-8 items-center justify-center rounded-full transition duration-fast ease-out active:scale-90 ${
        active ? "text-accent-strong" : "text-text-tertiary hover:text-text-primary"
      }`}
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
        {justCopied ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
      </ActionButton>

      {canSpeak && (
        <ActionButton label={isSpeaking ? "Stop reading" : "Read out loud"} onClick={onSpeak} active={isSpeaking}>
          <SpeakerIcon className="h-4 w-4" />
        </ActionButton>
      )}

      <ActionButton label={liked ? "Remove like" : "Like"} onClick={() => onFeedback(liked ? null : "like")} active={liked}>
        <ThumbUpIcon className="h-4 w-4" filled={liked} />
      </ActionButton>

      <ActionButton
        label={disliked ? "Remove dislike" : "Dislike"}
        onClick={() => onFeedback(disliked ? null : "dislike")}
        active={disliked}
      >
        <ThumbDownIcon className="h-4 w-4" filled={disliked} />
      </ActionButton>

      <ActionButton label="Share" onClick={handleShare}>
        <ShareIcon className="h-4 w-4" />
      </ActionButton>

      {canRetry && (
        <ActionButton label="Try again" onClick={onRetry}>
          <RetryIcon className="h-4 w-4" />
        </ActionButton>
      )}
    </div>
  );
}
