/** Add `months` to a YYYY-MM string (months may be negative). */
export function addMonthsYm(periodYm: string, months: number): string {
  const [ys, ms] = periodYm.split("-");
  const year = Number(ys);
  const month = Number(ms);
  if (!year || !month || month < 1 || month > 12) {
    throw new Error(`Invalid periodYm: ${periodYm}`);
  }
  const idx = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(idx / 12);
  const nextMonth = (idx % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
}

/** True when `periodYm` is on or before `paidThroughYm`. */
export function isPeriodCoveredByPrepaid(
  periodYm: string,
  paidThroughYm: string | null | undefined,
): boolean {
  if (!paidThroughYm) return false;
  return periodYm <= paidThroughYm;
}

/** Pick the later of two YYYY-MM values (null-safe). */
export function maxPeriodYm(
  a: string | null | undefined,
  b: string | null | undefined,
): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a >= b ? a : b;
}
