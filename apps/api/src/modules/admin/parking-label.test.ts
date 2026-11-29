import { describe, expect, test } from "bun:test";
import { parseParkingLabel } from "./parking-label";

describe("parseParkingLabel", () => {
  test("parses wing-prefixed KH form parking labels", () => {
    expect(parseParkingLabel("A - 203")).toEqual({ wing: "A", number: "203" });
    expect(parseParkingLabel("B/101")).toEqual({ wing: "B", number: "101" });
    expect(parseParkingLabel("A 303")).toEqual({ wing: "A", number: "303" });
    expect(parseParkingLabel("A302")).toEqual({ wing: "A", number: "302" });
    expect(parseParkingLabel("P-1204")).toEqual({ wing: "P", number: "1204" });
    expect(parseParkingLabel("12")).toEqual({ wing: null, number: "12" });
  });
});
