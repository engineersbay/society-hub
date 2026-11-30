import { describe, expect, test } from "bun:test";
import {
  ageBucketForPerson,
  canonicalParkingLabel,
  sumAgeBuckets,
} from "./household-consistency";

describe("household-consistency", () => {
  test("classifies by DOB into child, adult, senior", () => {
    const asOf = new Date("2026-11-30");
    expect(
      ageBucketForPerson({ dateOfBirth: "2020-01-15", asOf }),
    ).toBe("child");
    expect(
      ageBucketForPerson({ dateOfBirth: "1990-06-01", asOf }),
    ).toBe("adult");
    expect(
      ageBucketForPerson({ dateOfBirth: "1960-01-01", asOf }),
    ).toBe("senior");
  });

  test("relationship child wins when DOB missing", () => {
    expect(ageBucketForPerson({ relationship: "child" })).toBe("child");
    expect(ageBucketForPerson({ relationship: "spouse" })).toBe("adult");
    expect(ageBucketForPerson({})).toBe("adult");
  });

  test("sums buckets for flat age counts", () => {
    expect(
      sumAgeBuckets(["adult", "adult", "child", "senior", "adult"]),
    ).toEqual({
      adultCount: 3,
      childCount: 1,
      seniorCitizenCount: 1,
    });
  });

  test("canonical parking label uses wing-number for puzzle lots", () => {
    expect(
      canonicalParkingLabel({
        kind: "puzzle",
        wing: "c",
        slotNumber: "304",
      }),
    ).toBe("C-304");
    expect(
      canonicalParkingLabel({
        kind: "open",
        wing: null,
        slotNumber: "12",
      }),
    ).toBe("12");
  });
});
