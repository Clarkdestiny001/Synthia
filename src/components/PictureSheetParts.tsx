import type { ReactNode, SVGProps } from "react";
import { ChevronRightIcon } from "./icons";

/**
 * Shared pieces of the two "change picture" sheets (a character's picture and your own profile picture), so they
 * look and behave the same: a grab handle, a round preview, a short list of ways to pick a picture, and one
 * save button. Nothing here knows about saving. It only draws.
 */

export function SheetHandle() {
  return <span aria-hidden="true" className="mx-auto -mt-1 h-1 w-11 shrink-0 rounded-full bg-[var(--glass-1-border)]" />;
}

/** The round preview with a soft ring around it. */
export function RoundPreview({ children, size = 176 }: { children: ReactNode; size?: number }) {
  return (
    <div
      className="overflow-hidden rounded-full border-4 border-[var(--bg-elevated)] shadow-[0_6px_22px_var(--shadow-color)] ring-1 ring-[var(--glass-1-border)]"
      style={{ width: size, height: size }}
    >
      {children}
    </div>
  );
}

export function UploadFileIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
      <path d="M12 17v-6" />
      <path d="m9.5 13.5 2.5-2.5 2.5 2.5" />
    </svg>
  );
}

export interface PictureOption {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Shown as open, for the option that expands a list underneath. */
  open?: boolean;
  testId?: string;
}

/** One grouped card of rows. Each row has a soft round icon, a label and a chevron. */
export function PictureOptionList({ options }: { options: PictureOption[] }) {
  return (
    <div className="overflow-hidden rounded-[1.5rem] border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] shadow-[0_2px_10px_var(--shadow-color)]">
      {options.map((option, index) => (
        <button
          key={option.key}
          type="button"
          onClick={option.onClick}
          disabled={option.disabled}
          aria-expanded={option.open === undefined ? undefined : option.open}
          data-testid={option.testId}
          className={`flex w-full items-center gap-3.5 px-3.5 py-3 text-start active:bg-[color-mix(in_srgb,var(--accent-strong)_8%,transparent)] disabled:opacity-50 ${index > 0 ? "border-t border-[var(--glass-1-border)]" : ""}`}
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--accent-strong)_14%,transparent)] text-accent-strong">
            {option.icon}
          </span>
          <span className="flex-1 text-body font-semibold text-text-primary">{option.label}</span>
          <ChevronRightIcon className={`h-5 w-5 text-text-tertiary transition-transform ${option.open ? "rotate-90 rtl:-rotate-90" : ""}`} />
        </button>
      ))}
    </div>
  );
}

/** The one big button at the bottom. Soft and pale until there is something to save. */
export const SAVE_BUTTON_CLASS =
  "w-full rounded-full bg-accent-strong px-4 py-3.5 text-body font-semibold text-white shadow-[0_6px_18px_color-mix(in_srgb,var(--accent-strong)_35%,transparent)] active:scale-[0.99] disabled:bg-[color-mix(in_srgb,var(--accent-strong)_26%,transparent)] disabled:text-accent-strong disabled:shadow-none disabled:active:scale-100";
