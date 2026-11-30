/** Client helpers for society funds / Indian FY display. */

export function rupees(paise: number) {
  return `₹${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fyLabel(fyStartYear: number) {
  const end = String(fyStartYear + 1).slice(-2);
  return `FY ${fyStartYear}–${end}`;
}

export function currentFyStartYear(now = new Date()) {
  const month = now.getMonth();
  const year = now.getFullYear();
  return month >= 3 ? year : year - 1;
}

export function chargeStatusLabel(status: string) {
  if (status === "awaiting") return "Awaiting approval";
  if (status === "received") return "Received";
  if (status === "rejected") return "Rejected";
  return "Unpaid";
}

export function chargeStatusClass(status: string) {
  if (status === "awaiting") return "text-[var(--saffron)]";
  if (status === "received") return "text-[var(--success)]";
  if (status === "rejected") return "text-[var(--danger)]";
  return "text-black/55";
}

export const REDUCTION_KINDS = [
  { value: "security", label: "Security pay" },
  { value: "team_payment", label: "Team payment" },
  { value: "amc", label: "Annual AMC" },
  { value: "mandir_puja", label: "Mandir puja" },
  { value: "pujari_salary", label: "Pujari salary" },
  { value: "other", label: "Other" },
] as const;
