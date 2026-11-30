import { describe, expect, it } from "bun:test";
import {
  computeClosingBalance,
  currentFyStartYear,
  dateInFy,
  defaultTitleForKind,
  fyDateWindow,
  fyLabel,
  fyPeriodMonths,
  makeImportKey,
  monthBucketFromDate,
  periodYmInFy,
} from "./fy";

describe("funds fy helpers", () => {
  it("labels FY 2025 as FY 2025–26", () => {
    expect(fyLabel(2025)).toBe("FY 2025–26");
  });

  it("uses April as the FY boundary for currentFyStartYear", () => {
    expect(currentFyStartYear(new Date("2026-03-15T10:00:00"))).toBe(2025);
    expect(currentFyStartYear(new Date("2026-04-02T10:00:00"))).toBe(2026);
  });

  it("builds April–March period months", () => {
    const months = fyPeriodMonths(2025);
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ periodYm: "2025-04", label: "Apr" });
    expect(months[11]).toEqual({ periodYm: "2026-03", label: "Mar" });
  });

  it("includes March in the same FY period window and April in the next", () => {
    expect(periodYmInFy("2026-03", 2025)).toBe(true);
    expect(periodYmInFy("2026-04", 2025)).toBe(false);
    expect(dateInFy("2026-03-31", 2025)).toBe(true);
    expect(dateInFy("2026-04-02T12:00:00.000Z", 2025)).toBe(false);
    expect(dateInFy("2026-04-02T12:00:00.000Z", 2026)).toBe(true);
  });

  it("exposes the FY date window", () => {
    expect(fyDateWindow(2025)).toEqual({
      start: "2025-04-01",
      end: "2026-03-31",
    });
  });

  it("computes closing balance from opening + received + receipts − reductions", () => {
    const result = computeClosingBalance({
      openingBalancePaise: 100_00,
      receivedPaymentsPaise: 500_00,
      receiptsPaise: 50_00,
      reductionsPaise: 200_00,
    });
    expect(result.collectedPaise).toBe(550_00);
    expect(result.closingBalancePaise).toBe(450_00);
  });

  it("builds a stable import key for re-upload updates", () => {
    const a = makeImportKey({
      fy: 2024,
      rowType: "collection",
      wing: "A",
      flatNumber: "101",
      kind: "",
      title: "Sports",
      date: "2024-06-01",
    });
    const b = makeImportKey({
      fy: 2024,
      rowType: "collection",
      wing: "A",
      flatNumber: "101",
      kind: "",
      title: "Sports",
      date: "2024-06-01",
    });
    expect(a).toBe(b);
    expect(a).toContain("2024|collection|a|101");
  });

  it("buckets a date into YYYY-MM", () => {
    expect(monthBucketFromDate("2025-07-15T09:30:00.000Z")).toBe("2025-07");
    expect(monthBucketFromDate("2026-03-31")).toBe("2026-03");
  });

  it("maps reduction kinds to default titles and falls back to the kind", () => {
    expect(defaultTitleForKind("security")).toBe("Security pay");
    expect(defaultTitleForKind("other")).toBe("Other");
    expect(defaultTitleForKind("custom_kind")).toBe("custom_kind");
  });
});
