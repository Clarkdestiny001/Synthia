import { useEffect, useRef } from "react";

/**
 * The Admin Centre section tabs: separate glass pills, with a small number badge when something is waiting.
 * Only the Admin Centre uses this, so the grey segmented bar used on other screens is untouched.
 */
export interface AdminTabOption<T extends string> {
  value: T;
  label: string;
  /** A count to show in a small circle. Nothing shows when it is 0 or missing. */
  badge?: number;
}

export function AdminTabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: AdminTabOption<T>[];
  onChange: (next: T) => void;
}) {
  const row = useRef<HTMLDivElement | null>(null);
  // On a very narrow phone the row can scroll sideways. Keep the open tab in view.
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!chosen || !row.current) return;
    const box = row.current;
    if (chosen.offsetLeft + chosen.offsetWidth > box.scrollLeft + box.clientWidth || chosen.offsetLeft < box.scrollLeft) {
      box.scrollTo({ left: chosen.offsetLeft - 16, behavior: "smooth" });
    }
  }, [value]);

  return (
    <div
      ref={row}
      role="radiogroup"
      aria-label={label}
      className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const selected = option.value === value;
        const count = option.badge ?? 0;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`flex min-h-[2.6rem] shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 text-[0.8rem] font-medium leading-none shadow-sm transition duration-fast ease-out active:scale-[0.97] ${
              selected
                ? "border-transparent bg-[linear-gradient(135deg,var(--accent),var(--accent-strong))] text-white"
                : "border-[var(--glass-1-border)] bg-[color-mix(in_srgb,var(--bg-elevated)_78%,transparent)] text-text-secondary"
            }`}
          >
            <span>{option.label}</span>
            {count > 0 && (
              <span
                aria-label={`${count} waiting`}
                className={`flex h-[1.25rem] min-w-[1.25rem] items-center justify-center rounded-full px-1 text-[0.72rem] font-semibold ${
                  selected ? "bg-white/25 text-white" : "bg-accent-strong text-white"
                }`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
