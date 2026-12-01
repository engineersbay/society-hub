import { describe, expect, test } from "bun:test";
import { addMonthsYm, isPeriodCoveredByPrepaid, maxPeriodYm } from "./period";

describe("bill period helpers", () => {
  test("addMonthsYm crosses year boundaries", () => {
    expect(addMonthsYm("2026-12", 1)).toBe("2027-01");
    expect(addMonthsYm("2026-12", 6)).toBe("2027-06");
    expect(addMonthsYm("2026-04", 11)).toBe("2027-03");
  });

  test("prepaid coverage is inclusive through the paid-through month", () => {
    expect(isPeriodCoveredByPrepaid("2026-12", "2027-03")).toBe(true);
    expect(isPeriodCoveredByPrepaid("2027-03", "2027-03")).toBe(true);
    expect(isPeriodCoveredByPrepaid("2027-04", "2027-03")).toBe(false);
    expect(isPeriodCoveredByPrepaid("2026-12", null)).toBe(false);
  });

  test("maxPeriodYm picks the later month", () => {
    expect(maxPeriodYm("2026-06", "2026-12")).toBe("2026-12");
    expect(maxPeriodYm(null, "2026-06")).toBe("2026-06");
    expect(maxPeriodYm("2026-06", null)).toBe("2026-06");
  });
});
