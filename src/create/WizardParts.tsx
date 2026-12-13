import { useState, type ReactNode, type SVGProps } from "react";
import { CheckIcon, CloseIcon } from "../components/icons";
import { useT } from "../i18n";
import { LIMITS, STEPS } from "./wizard.logic";

/** Small building blocks for the character wizard. Colours come from the Home look (home.css) so it follows the theme. */

function Svg({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {children}
    </svg>
  );
}
export const SparkleIcon = (p: SVGProps<SVGSVGElement>) => (
  <Svg {...p}>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
  </Svg>
);
export const BookIcon = (p: SVGProps<SVGSVGElement>) => (
  <Svg {...p}>
    <path d="M3 5.5C5 4.5 8 4.5 12 6.5c4-2 7-2 9-1v13c-2-1-5-1-9 1-4-2-7-2-9-1z" />
    <path d="M12 6.5v13" />
  </Svg>
);
export const ShieldIcon = (p: SVGProps<SVGSVGElement>) => (
  <Svg {...p}>
    <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
    <path d="M9 12l2 2 4-4" />
  </Svg>
);
export const EyeIcon = (p: SVGProps<SVGSVGElement>) => (
  <Svg {...p}>
    <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);
export const ArrowRightIcon = (p: SVGProps<SVGSVGElement>) => (
  <Svg {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);
export const ArrowLeftIcon = (p: SVGProps<SVGSVGElement>) => (
  <Svg {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);

/** Six steps in a row. Finished steps show a tick, the current one is ringed, and visited steps can be tapped. */
export function Stepper({ step, reached, done, onGo }: { step: number; reached: number; done: boolean[]; onGo: (index: number) => void }) {
  const { t } = useT();
  return (
    <nav aria-label={t("create.stepper.progress")} className="flex items-center justify-center">
      {STEPS.map((info, index) => {
        const current = index === step;
        const complete = !current && done[index];
        const canGo = index <= reached && !current;
        return (
          <div key={info.key} className="flex items-center">
            {index > 0 && <span aria-hidden="true" className={`h-0.5 w-4 rounded-full ${index <= reached && done[index - 1] ? "bg-[var(--h-btn)]" : "bg-[var(--h-line)]"}`} />}
            <button
              type="button"
              disabled={!canGo}
              onClick={() => onGo(index)}
              aria-current={current ? "step" : undefined}
              aria-label={t(complete ? "create.stepper.stepDone" : "create.stepper.step", { n: index + 1, label: info.label })}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-[0.8rem] font-bold transition duration-fast ease-out ${
                complete
                  ? "bg-[var(--h-btn)] text-white"
                  : current
                    ? "bg-[var(--h-btn)] text-white ring-4 ring-[color:color-mix(in_srgb,var(--h-btn)_35%,transparent)]"
                    : "border border-[var(--h-line)] text-[color:var(--h-sub)]"
              } ${canGo ? "active:scale-90" : ""}`}
            >
              {complete ? <CheckIcon className="h-4 w-4" /> : index + 1}
            </button>
          </div>
        );
      })}
    </nav>
  );
}

export function SectionCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="h-card-strong flex flex-col gap-5 rounded-[1.75rem] p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--h-btn)] text-white">{icon}</span>
        <h2 className="h-text text-[1.15rem] font-bold uppercase tracking-wide">{title}</h2>
      </div>
      {children}
    </section>
  );
}

export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="h-accent text-[1rem] font-semibold">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[0.88rem] font-medium text-[#c2412d] dark:text-[#ff8a75]">
          {error}
        </p>
      ) : (
        hint && <p className="h-sub text-[0.85rem]">{hint}</p>
      )}
    </div>
  );
}

export const inputClass =
  "h-chip w-full rounded-full px-5 py-3.5 text-[1rem] text-[color:var(--h-text)] placeholder:text-[color:var(--h-sub)] focus:border-[var(--h-accent)] focus:outline-none";
export const areaClass =
  "h-chip w-full resize-none rounded-[1.5rem] px-5 py-4 text-[1rem] leading-relaxed text-[color:var(--h-text)] placeholder:text-[color:var(--h-sub)] focus:border-[var(--h-accent)] focus:outline-none";

/** A pill that is on or off. Used for traits and the speaking style quick-adds. */
export function Pill({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="h-chip flex items-center gap-1.5 rounded-full px-4 py-2.5 text-[0.95rem] font-semibold text-[color:var(--h-text)] transition duration-fast ease-out active:scale-95 aria-pressed:!border-transparent aria-pressed:!bg-[var(--h-btn)] aria-pressed:!text-white"
    >
      {on && <CheckIcon className="h-4 w-4" />}
      {label}
    </button>
  );
}

export function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="h-card flex w-full items-center gap-3 rounded-[1.25rem] px-4 py-3.5 text-start active:scale-[0.99]"
    >
      <span className="min-w-0 flex-1">
        <span className="h-text block text-[1rem] font-semibold">{label}</span>
        {hint && <span className="h-sub block text-[0.8rem]">{hint}</span>}
      </span>
      <span className={`flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition duration-fast ease-out ${on ? "justify-end bg-[var(--h-btn)]" : "justify-start bg-[var(--h-line)]"}`}>
        <span className="h-6 w-6 rounded-full bg-white shadow" />
      </span>
    </button>
  );
}

/** Type a value and press Add (or Enter, or comma). Each value becomes a removable pill. Nothing is lost on blur. */
export function TagInput({
  id,
  values,
  onChange,
  placeholder,
  max,
  maxEach,
}: {
  id: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  max: number;
  maxEach: number;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState("");
  const full = values.length >= max;

  function commit() {
    const text = draft.trim().slice(0, maxEach);
    if (text && !full && !values.some((v) => v.toLowerCase() === text.toLowerCase())) onChange([...values, text]);
    setDraft("");
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex gap-2">
        <input
          id={id}
          value={draft}
          maxLength={maxEach}
          disabled={full}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              commit();
            }
          }}
          onBlur={commit}
          enterKeyHint="done"
          placeholder={full ? t("create.tag.max", { max }) : placeholder}
          className={inputClass}
        />
        <button type="button" onClick={commit} disabled={!draft.trim() || full} className="h-btn shrink-0 rounded-full px-5 text-[0.95rem] font-semibold active:scale-95 disabled:opacity-40">
          {t("create.tag.add")}
        </button>
      </div>
      {values.length > 0 && (
        <ul className="flex flex-col gap-2">
          {values.map((value) => (
            <li key={value} className="h-card flex items-center gap-2 rounded-2xl py-2 ps-4 pe-2">
              <span className="h-text min-w-0 flex-1 break-words text-[0.95rem]">{value}</span>
              <button type="button" onClick={() => onChange(values.filter((v) => v !== value))} aria-label={t("create.tag.remove", { value })} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full active:scale-90">
                <CloseIcon className="h-sub h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export { LIMITS };
