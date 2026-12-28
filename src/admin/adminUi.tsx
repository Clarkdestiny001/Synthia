import type { ReactNode } from "react";
import { BackIcon } from "../components/icons";

/** Small building blocks for the Admin Centre. Compact on purpose: this is read on a phone. */

type Tone = "neutral" | "accent" | "coral" | "good";

const TONES: Record<Tone, string> = {
  neutral: "bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] text-text-secondary",
  accent: "bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-accent",
  coral: "bg-[color-mix(in_srgb,var(--coral-400)_18%,transparent)] text-coral",
  good: "bg-[color-mix(in_srgb,#34d399_18%,transparent)] text-emerald-500",
};

export function Chip({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[0.7rem] font-semibold leading-tight ${TONES[tone]}`}>{children}</span>;
}

export function Card({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  const cls = "flex w-full flex-col gap-1.5 rounded-2xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] px-3.5 py-3 text-start shadow-sm";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} transition duration-fast ease-out active:scale-[0.99]`}>
      {children}
    </button>
  ) : (
    <div className={cls}>{children}</div>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return <p className="px-1 text-[0.72rem] font-semibold uppercase tracking-wider text-text-tertiary">{children}</p>;
}

export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <Heading>{title}</Heading>
      {children}
    </section>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <p className="px-1 text-[0.85rem] leading-snug text-text-secondary">{children}</p>;
}

export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[2.5rem] w-fit items-center gap-1.5 rounded-full pe-3 text-[0.9rem] font-medium text-accent active:scale-95">
      <BackIcon className="h-4 w-4" />
      {label}
    </button>
  );
}

export function SmallButton({
  children,
  onClick,
  disabled,
  tone = "neutral",
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "neutral" | "accent" | "coral";
}) {
  const styles = {
    neutral: "bg-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] text-text-primary",
    accent: "bg-accent-strong text-white",
    coral: "bg-[color-mix(in_srgb,var(--coral-400)_20%,transparent)] text-coral",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`min-h-[2.75rem] flex-1 rounded-full px-3 text-[0.9rem] font-semibold transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40 ${styles[tone]}`}
    >
      {children}
    </button>
  );
}

/** Asks "are you sure" before a decision is recorded. */
export function ConfirmPanel({
  question,
  detail,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  question: string;
  detail?: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div role="alertdialog" aria-label={question} className="flex flex-col gap-2 rounded-2xl border border-accent/50 bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] px-3.5 py-3">
      <p className="text-body font-semibold text-text-primary">{question}</p>
      {detail && <p className="whitespace-pre-wrap break-words text-[0.85rem] leading-snug text-text-secondary">{detail}</p>}
      {error && (
        <p role="alert" className="text-[0.85rem] text-coral">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <SmallButton onClick={onCancel} disabled={busy}>
          Cancel
        </SmallButton>
        <SmallButton onClick={onConfirm} disabled={busy} tone="accent">
          {busy ? "Saving..." : "Confirm"}
        </SmallButton>
      </div>
    </div>
  );
}
