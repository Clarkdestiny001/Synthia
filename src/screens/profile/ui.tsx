import type { ComponentType, ReactNode } from "react";
import { ChevronRightIcon } from "../../components/icons";
import { useT } from "../../i18n";

export type IconComponent = ComponentType<{ className?: string }>;

/** A titled group of rows. The title is small capitals above a soft rounded card that holds the rows. */
export function Section({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {title && <p className="px-3 text-[0.75rem] font-semibold uppercase tracking-wider text-text-tertiary">{title}</p>}
      <div className="overflow-hidden rounded-3xl border border-[var(--glass-1-border)] bg-[var(--bg-elevated)] shadow-sm">{children}</div>
      {hint && <p className="px-3 text-[0.8rem] leading-snug text-text-tertiary">{hint}</p>}
    </section>
  );
}

/** One tappable (or plain) row: icon, label, optional value, optional "Soon" tag and chevron. */
export function Row({
  icon: Icon,
  label,
  value,
  soon,
  onClick,
}: {
  icon: IconComponent;
  label: string;
  value?: string;
  soon?: boolean;
  onClick?: () => void;
}) {
  const { t } = useT();
  const content = (
    <>
      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--accent)_13%,transparent)] text-accent">
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1 text-start">
        <span className="block text-body font-medium text-text-primary">{label}</span>
        {value && <span className="block truncate text-[0.8rem] text-text-tertiary">{value}</span>}
      </span>
      {soon && (
        <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] px-2 py-0.5 text-[0.7rem] font-semibold text-accent">
          {t("profile.soon")}
        </span>
      )}
      {onClick && <ChevronRightIcon className="h-4 w-4 shrink-0 text-text-tertiary" />}
    </>
  );
  const base =
    "relative flex min-h-[3.5rem] w-full items-center gap-3 px-4 py-2.5 after:absolute after:bottom-0 after:end-0 after:start-[4.25rem] after:h-px after:bg-[var(--glass-1-border)] last:after:hidden";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={`${base} transition duration-fast ease-out active:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]`}
    >
      {content}
    </button>
  ) : (
    <div className={base}>{content}</div>
  );
}

/** Choose one of a few options: a compact segmented control that sits directly on the page. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconComponent; style?: { fontFamily?: string } }[];
  onChange: (next: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-full gap-1 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] p-1">
      {options.map(({ value: optionValue, label: optionLabel, icon: Icon, style }) => {
        const selected = value === optionValue;
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(optionValue)}
            style={style}
            className={`flex min-h-[2.5rem] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-1 text-center text-[0.85rem] font-medium leading-tight transition duration-fast ease-out active:scale-[0.98] ${
              selected ? "bg-accent-strong text-white shadow-sm" : "text-text-secondary"
            }`}
          >
            {Icon && <Icon className="h-4 w-4 shrink-0" />}
            <span>{optionLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A plain explanatory card. */
export function InfoCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="border-t border-[var(--glass-1-border)] pt-4">
      {title && <p className="text-body font-semibold text-text-primary">{title}</p>}
      <div className={`flex flex-col gap-2 text-[0.9rem] leading-relaxed text-text-secondary ${title ? "mt-1.5" : ""}`}>{children}</div>
    </div>
  );
}

/** A page for something that is planned but not built. It says so plainly and explains what it needs. */
export function ComingSoon({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useT();
  return (
    <InfoCard>
      <span className="w-fit rounded-full bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] px-2.5 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide text-accent">
        {t("profile.comingSoon")}
      </span>
      <p className="text-body font-semibold text-text-primary">{title}</p>
      {children}
    </InfoCard>
  );
}

export function PrimaryButton({
  children,
  disabled,
  onClick,
  type = "button",
}: {
  children: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-[2.75rem] items-center justify-center gap-2 rounded-full bg-accent-strong px-5 py-2.5 text-body font-semibold text-white transition duration-fast ease-out active:scale-[0.98] disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** A labelled text field with a visible label, as the forms in the app use. */
export function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  readOnly,
  hint,
  maxLength,
}: {
  id: string;
  label: string;
  value: string;
  onChange?: (value: string) => void;
  type?: string;
  autoComplete?: string;
  readOnly?: boolean;
  hint?: string;
  maxLength?: number;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="px-1 text-[0.75rem] font-semibold text-text-tertiary">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        readOnly={readOnly}
        maxLength={maxLength}
        autoComplete={autoComplete}
        onChange={(event) => onChange?.(event.target.value)}
        className={`min-h-[2.75rem] w-full rounded-xl px-4 text-[0.95rem] focus:outline-none focus:ring-2 focus:ring-accent/40 ${
          readOnly ? "bg-transparent px-1 text-text-secondary" : "bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] text-text-primary"
        }`}
      />
      {hint && <p className="px-1 text-[0.75rem] text-text-tertiary">{hint}</p>}
    </div>
  );
}
