import { describe, expect, it } from "bun:test";
import {
  daysInMonth,
  formatDateOfBirth,
  parseIso,
  toIso,
} from "./date-picker-logic";

describe("date-picker-logic", () => {
  it("daysInMonth handles leap years", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2023, 2)).toBe(28);
    expect(daysInMonth(2024, 1)).toBe(31);
  });

  it("parseIso accepts valid dates and rejects junk", () => {
    expect(parseIso("1990-03-15")).toEqual({ year: 1990, month: 3, day: 15 });
    expect(parseIso(null)).toEqual({ year: null, month: null, day: null });
    expect(parseIso("bad")).toEqual({ year: null, month: null, day: null });
  });

  it("toIso clamps day to the month length", () => {
    expect(toIso(2023, 2, 31)).toBe("2023-02-28");
    expect(toIso(1990, 3, 5)).toBe("1990-03-05");
  });

  it("formatDateOfBirth formats a valid ISO date", () => {
    expect(formatDateOfBirth("1990-03-15")).toBe("15 Mar 1990");
  });

  it("formatDateOfBirth returns em dash for empty or invalid", () => {
    expect(formatDateOfBirth(null)).toBe("—");
    expect(formatDateOfBirth("")).toBe("—");
    expect(formatDateOfBirth("not-a-date")).toBe("—");
  });
});
