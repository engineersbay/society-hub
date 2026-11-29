import { useEffect, useId, useMemo, useState } from "react";
import {
  MONTHS,
  daysInMonth,
  formatDateOfBirth,
  parseIso,
  toIso,
} from "./date-picker-logic";

export { formatDateOfBirth } from "./date-picker-logic";

/**
 * Birthday-friendly date picker: linked day / month / year selects.
 * Empty = no date. Large tap targets for phone (~375px).
 */
export function ShDatePicker({
  id,
  value,
  onChange,
  label = "Date of birth (optional)",
  hint = "Used later for birthday wishes.",
  disabled,
  minYear = 1900,
  testId = "date-picker",
}: {
  id?: string;
  value: string | null;
  onChange: (next: string | null) => void;
  label?: string;
  hint?: string;
  disabled?: boolean;
  minYear?: number;
  testId?: string;
}) {
  const autoId = useId();
  const baseId = id ?? autoId;
  const parsed = parseIso(value);
  const [year, setYear] = useState<number | null>(parsed.year);
  const [month, setMonth] = useState<number | null>(parsed.month);
  const [day, setDay] = useState<number | null>(parsed.day);
  const thisYear = new Date().getFullYear();

  useEffect(() => {
    const next = parseIso(value);
    setYear(next.year);
    setMonth(next.month);
    setDay(next.day);
  }, [value]);

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = thisYear; y >= minYear; y -= 1) list.push(y);
    return list;
  }, [thisYear, minYear]);

  const maxDay =
    year != null && month != null ? daysInMonth(year, month) : 31;
  const days = useMemo(
    () => Array.from({ length: maxDay }, (_, i) => i + 1),
    [maxDay],
  );

  function commit(
    nextYear: number | null,
    nextMonth: number | null,
    nextDay: number | null,
  ) {
    setYear(nextYear);
    setMonth(nextMonth);
    setDay(nextDay);
    if (nextYear == null && nextMonth == null && nextDay == null) {
      onChange(null);
      return;
    }
    if (nextYear != null && nextMonth != null && nextDay != null) {
      onChange(toIso(nextYear, nextMonth, nextDay));
      return;
    }
    if (value) onChange(null);
  }

  return (
    <div className="sh-field" data-testid={testId}>
      <span className="label" id={`${baseId}-label`}>
        {label}
      </span>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-labelledby={`${baseId}-label`}
      >
        <select
          id={`${baseId}-day`}
          className="input min-w-[4.5rem] flex-1"
          aria-label="Day"
          disabled={disabled}
          data-testid={`${testId}-day`}
          value={day != null && day <= maxDay ? day : ""}
          onChange={(e) => {
            const d = e.target.value ? Number(e.target.value) : null;
            commit(year, month, d);
          }}
        >
          <option value="">Day</option>
          {days.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          id={`${baseId}-month`}
          className="input min-w-[8rem] flex-[1.4]"
          aria-label="Month"
          disabled={disabled}
          data-testid={`${testId}-month`}
          value={month ?? ""}
          onChange={(e) => {
            const m = e.target.value ? Number(e.target.value) : null;
            commit(year, m, day);
          }}
        >
          <option value="">Month</option>
          {MONTHS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <select
          id={`${baseId}-year`}
          className="input min-w-[5.5rem] flex-1"
          aria-label="Year"
          disabled={disabled}
          data-testid={`${testId}-year`}
          value={year ?? ""}
          onChange={(e) => {
            const y = e.target.value ? Number(e.target.value) : null;
            commit(y, month, day);
          }}
        >
          <option value="">Year</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      {hint ? (
        <p className="mt-1 text-xs text-black/45" data-testid={`${testId}-hint`}>
          {hint}
        </p>
      ) : null}
      {(value || year != null || month != null || day != null) && (
        <button
          type="button"
          className="btn btn-ghost btn-sm mt-1 px-0"
          disabled={disabled}
          data-testid={`${testId}-clear`}
          onClick={() => commit(null, null, null)}
        >
          Clear date
        </button>
      )}
    </div>
  );
}
