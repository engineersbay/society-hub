export const MONTHS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
] as const;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseIso(value: string | null | undefined): {
  year: number | null;
  month: number | null;
  day: number | null;
} {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { year: null, month: null, day: null };
  }
  const [y, m, d] = value.split("-").map(Number);
  return { year: y ?? null, month: m ?? null, day: d ?? null };
}

export function toIso(year: number, month: number, day: number): string {
  const maxDay = daysInMonth(year, month);
  const safeDay = Math.min(day, maxDay);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(safeDay).padStart(2, "0")}`;
}

/** Format YYYY-MM-DD for read-only display (e.g. 15 Mar 1990). */
export function formatDateOfBirth(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const { year, month, day } = parseIso(iso);
  if (year == null || month == null || day == null) return "—";
  const label = MONTHS.find((m) => m.value === month)?.label.slice(0, 3) ?? "";
  return `${day} ${label} ${year}`;
}
