import { useMemo, useState, type ReactNode } from "react";
import { useT, formatDate } from "../i18n";
import { countryOptions } from "../lib/countries";
import { openLegalDoc } from "../legal/legalViewer";
import type { LegalDocId } from "../legal/documents";

const selectClass =
  "h-11 w-full appearance-none rounded-[0.9rem] border border-[#ddd6f7] bg-white ps-3 pe-7 text-[0.92rem] text-[#15153f] transition focus:border-[#7b4dff] focus:outline-none focus:ring-2 focus:ring-[#7b4dff]/25";

function daysIn(month: number, year: number): number {
  if (!month) return 31;
  return new Date(year || 2000, month, 0).getDate();
}

function Caret() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="pointer-events-none absolute end-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6a3df0]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 8l5 5 5-5" />
    </svg>
  );
}

function Pick({ label, value, onChange, children }: { label: string;value: string;onChange: (next: string) => void;children: ReactNode }) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className={`${selectClass} ${value ? "" : "text-[#9a97c0]"}`}>
        {children}
      </select>
      <Caret />
    </label>
  );
}

/** Month, day and year pickers. Returns YYYY-MM-DD once all three are chosen, otherwise an empty string. */
export function useDobFields() {
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [year, setYear] = useState("");
  const dob = month && day && year ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "";
  return { month, day, year, setMonth, setDay, setYear, dob };
}

export function DobFields({ fields }: { fields: ReturnType < typeof useDobFields > }) {
  const { t, language } = useT();
  const { month, day, year, setMonth, setDay, setYear } = fields;
  const monthNames = useMemo(() => Array.from({ length: 12 }, (_, index) => formatDate(new Date(2000, index, 1), { month: "long" })), [language]);
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => Array.from({ length: 110 }, (_, index) => thisYear - index), [thisYear]);
  const dayCount = daysIn(Number(month), Number(year));
  
  function changeMonth(next: string) {
    setMonth(next);
    if (day && Number(day) > daysIn(Number(next), Number(year))) setDay("");
  }
  
  function changeYear(next: string) {
    setYear(next);
    if (day && Number(day) > daysIn(Number(month), Number(next))) setDay("");
  }
  
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 px-1 text-[0.78rem] font-semibold text-[#5c5a85]">{t("age.dob")}</legend>
      <div className="grid grid-cols-[1.5fr_1fr_1.2fr] gap-2">
        <Pick label={t("auth.setup.month")} value={month} onChange={changeMonth}>
          <option value="" disabled>
            {t("auth.setup.month")}
          </option>
          {monthNames.map((label, index) => (
            <option key={index} value={String(index + 1)}>
              {label}
            </option>
          ))}
        </Pick>
        <Pick label={t("auth.setup.day")} value={day} onChange={setDay}>
          <option value="" disabled>
            {t("auth.setup.day")}
          </option>
          {Array.from({ length: dayCount }, (_, index) => (
            <option key={index + 1} value={String(index + 1)}>
              {index + 1}
            </option>
          ))}
        </Pick>
        <Pick label={t("auth.setup.year")} value={year} onChange={changeYear}>
          <option value="" disabled>
            {t("auth.setup.year")}
          </option>
          {years.map((option) => (
            <option key={option} value={String(option)}>
              {option}
            </option>
          ))}
        </Pick>
      </div>
    </fieldset>
  );
}

export function CountryField({ value, onChange }: { value: string;onChange: (next: string) => void }) {
  const { t, language } = useT();
  const options = useMemo(() => countryOptions(language), [language]);
  return (
    <label className="flex flex-col gap-1">
      <span className="px-1 text-[0.78rem] font-semibold text-[#5c5a85]">{t("age.country")}</span>
      <span className="relative block">
        <select value={value} onChange={(event) => onChange(event.target.value)} className={`${selectClass} ${value ? "" : "text-[#9a97c0]"}`}>
          <option value="" disabled>
            {t("age.countryPick")}
          </option>
          {options.map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}
            </option>
          ))}
        </select>
        <Caret />
      </span>
    </label>
  );
}

const boxClass = "mt-0.5 h-4 w-4 shrink-0 accent-[#6a3df0]";

function ReadLink({ doc }: { doc: LegalDocId }) {
  const { t } = useT();
  return (
    <button type="button" onClick={() => openLegalDoc(doc)} className="-my-1 shrink-0 py-1 ps-1 text-[0.8rem] font-semibold text-[#6a3df0] underline underline-offset-2">
      {t("legal.read")}
    </button>
  );
}

/** Two separate acknowledgements: the Terms of Service, and the Privacy Policy. Each can be opened and read first. */
export function ConsentChecks({ terms, privacy, onTerms, onPrivacy }: { terms: boolean;privacy: boolean;onTerms: (v: boolean) => void;onPrivacy: (v: boolean) => void }) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-2 text-[0.8rem] leading-snug text-[#3b3a66]">
        <label className="flex flex-1 items-start gap-2">
          <input type="checkbox" checked={terms} onChange={(event) => onTerms(event.target.checked)} className={boxClass} />
          <span>{t("age.terms")}</span>
        </label>
        <ReadLink doc="terms" />
      </div>
      <div className="flex items-start gap-2 text-[0.8rem] leading-snug text-[#3b3a66]">
        <label className="flex flex-1 items-start gap-2">
          <input type="checkbox" checked={privacy} onChange={(event) => onPrivacy(event.target.checked)} className={boxClass} />
          <span>{t("age.privacy")}</span>
        </label>
        <ReadLink doc="privacy" />
      </div>
    </div>
  );
}