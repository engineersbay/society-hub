/** Indian financial year helpers (1 April – 31 March). */

const MONTH_LABELS = [
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
  "Jan",
  "Feb",
  "Mar",
] as const;

export function fyLabel(fyStartYear: number): string {
  const end = String(fyStartYear + 1).slice(-2);
  return `FY ${fyStartYear}–${end}`;
}

/** Current FY start year from a Date (Asia/Kolkata calendar date is fine for local use). */
export function currentFyStartYear(now = new Date()): number {
  const month = now.getMonth(); // 0 = Jan
  const year = now.getFullYear();
  return month >= 3 ? year : year - 1;
}

/** Inclusive date window for a FY as YYYY-MM-DD. */
export function fyDateWindow(fyStartYear: number): { start: string; end: string } {
  return {
    start: `${fyStartYear}-04-01`,
    end: `${fyStartYear + 1}-03-31`,
  };
}

/** Twelve period_ym values April → March for a FY. */
export function fyPeriodMonths(fyStartYear: number): Array<{ periodYm: string; label: string }> {
  const out: Array<{ periodYm: string; label: string }> = [];
  for (let i = 0; i < 12; i++) {
    const monthIndex = (i + 3) % 12; // Apr=3 … Mar=2
    const year = i < 9 ? fyStartYear : fyStartYear + 1;
    const month = monthIndex + 1;
    out.push({
      periodYm: `${year}-${String(month).padStart(2, "0")}`,
      label: MONTH_LABELS[i]!,
    });
  }
  return out;
}

/** Whether a YYYY-MM period belongs to the FY (maintenance bill period). */
export function periodYmInFy(periodYm: string, fyStartYear: number): boolean {
  return fyPeriodMonths(fyStartYear).some((m) => m.periodYm === periodYm);
}

/** Whether an ISO datetime or YYYY-MM-DD falls inside the FY window. */
export function dateInFy(isoOrDate: string, fyStartYear: number): boolean {
  const day = isoOrDate.slice(0, 10);
  const { start, end } = fyDateWindow(fyStartYear);
  return day >= start && day <= end;
}

export function monthBucketFromDate(isoOrDate: string): string {
  return isoOrDate.slice(0, 7);
}

export type BalanceInput = {
  openingBalancePaise: number;
  receivedPaymentsPaise: number;
  receiptsPaise: number;
  reductionsPaise: number;
};

export function computeClosingBalance(input: BalanceInput): {
  collectedPaise: number;
  closingBalancePaise: number;
} {
  const collectedPaise = input.receivedPaymentsPaise + input.receiptsPaise;
  return {
    collectedPaise,
    closingBalancePaise:
      input.openingBalancePaise + collectedPaise - input.reductionsPaise,
  };
}

export function makeImportKey(parts: {
  fy: number;
  rowType: string;
  wing: string;
  flatNumber: string;
  kind: string;
  title: string;
  date: string;
}): string {
  return [
    parts.fy,
    parts.rowType,
    parts.wing.trim().toLowerCase(),
    parts.flatNumber.trim().toLowerCase(),
    parts.kind.trim().toLowerCase(),
    parts.title.trim().toLowerCase(),
    parts.date.trim(),
  ].join("|");
}

export const REDUCTION_KIND_LABELS: Record<string, string> = {
  security: "Security pay",
  team_payment: "Team payment",
  amc: "Annual AMC",
  mandir_puja: "Mandir puja",
  pujari_salary: "Pujari salary",
  other: "Other",
};

export function defaultTitleForKind(kind: string): string {
  return REDUCTION_KIND_LABELS[kind] ?? kind;
}
