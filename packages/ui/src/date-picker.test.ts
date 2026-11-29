import { describe, expect, it } from "bun:test";
import { formatDateOfBirth } from "./date-picker";

describe("formatDateOfBirth", () => {
  it("formats a valid ISO date", () => {
    expect(formatDateOfBirth("1990-03-15")).toBe("15 Mar 1990");
  });

  it("returns em dash for empty or invalid", () => {
    expect(formatDateOfBirth(null)).toBe("—");
    expect(formatDateOfBirth("")).toBe("—");
    expect(formatDateOfBirth("not-a-date")).toBe("—");
  });
});
