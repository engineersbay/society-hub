import { describe, expect, test } from "bun:test";
import {
  assignableParkingSlots,
  compareParkingSlots,
  parkingKindOf,
  parkingNumberHint,
  parkingSlotLabel,
  preferredParkingKind,
} from "./parking-picker";

const openFree = {
  id: "open-1",
  kind: "open" as const,
  wing: null,
  slotNumber: "12",
  flatId: null,
  flatNumber: null,
};
const puzzleTaken = {
  id: "puz-1",
  kind: "puzzle" as const,
  wing: "A",
  slotNumber: "101",
  flatId: "other-flat",
  flatNumber: "202",
};
const puzzleMine = {
  id: "puz-2",
  kind: "puzzle" as const,
  wing: "A",
  slotNumber: "102",
  flatId: "flat-1",
  flatNumber: "101",
};

describe("parking-picker", () => {
  test("treats missing kind as open so older lots still list", () => {
    expect(parkingKindOf({ kind: "puzzle" })).toBe("puzzle");
    expect(parkingKindOf({ kind: "open" })).toBe("open");
    expect(parkingKindOf({ kind: "" as "open" })).toBe("open");
  });

  test("labels puzzle as wing · number", () => {
    expect(parkingSlotLabel(puzzleTaken)).toBe("A · 101");
    expect(parkingSlotLabel(openFree)).toBe("12");
  });

  test("hides lots already assigned to another flat", () => {
    const rows = [openFree, puzzleTaken, puzzleMine];
    expect(
      assignableParkingSlots(rows, "puzzle", "flat-1", "").map((p) => p.id),
    ).toEqual(["puz-2"]);
    expect(
      assignableParkingSlots(rows, "open", "flat-1", "").map((p) => p.id),
    ).toEqual(["open-1"]);
  });

  test("wing scope keeps only matching free puzzle lots", () => {
    const freeB = {
      id: "puz-b",
      kind: "puzzle" as const,
      wing: "B",
      slotNumber: "201",
      flatId: null,
      flatNumber: null,
    };
    const freeA = {
      id: "puz-a-free",
      kind: "puzzle" as const,
      wing: "A",
      slotNumber: "205",
      flatId: null,
      flatNumber: null,
    };
    const rows = [puzzleMine, freeB, freeA, openFree];
    expect(
      assignableParkingSlots(rows, "puzzle", "flat-1", "puz-2", {
        wing: "A",
      }).map((p) => p.id),
    ).toEqual(["puz-2", "puz-a-free"]);
    expect(
      assignableParkingSlots(rows, "open", "flat-1", "", { wing: "A" }).map(
        (p) => p.id,
      ),
    ).toEqual(["open-1"]);
  });

  test("orders parking lots by wing then numeric slot", () => {
    const rows = [
      {
        id: "d-206",
        kind: "puzzle" as const,
        wing: "D",
        slotNumber: "206",
        flatId: null,
        flatNumber: null,
      },
      {
        id: "a-1001",
        kind: "puzzle" as const,
        wing: "A",
        slotNumber: "1001",
        flatId: null,
        flatNumber: null,
      },
      {
        id: "a-203",
        kind: "puzzle" as const,
        wing: "A",
        slotNumber: "203",
        flatId: null,
        flatNumber: null,
      },
      {
        id: "b-202",
        kind: "puzzle" as const,
        wing: "B",
        slotNumber: "202",
        flatId: null,
        flatNumber: null,
      },
    ];
    expect([...rows].sort(compareParkingSlots).map((p) => p.id)).toEqual([
      "a-203",
      "a-1001",
      "b-202",
      "d-206",
    ]);
    expect(
      assignableParkingSlots(rows, "puzzle", "flat-1", "").map((p) => p.id),
    ).toEqual(["a-203", "a-1001", "b-202", "d-206"]);
  });

  test("prefers the kind that actually has a free lot", () => {
    expect(preferredParkingKind([openFree], undefined, "flat-1", "")).toBe(
      "open",
    );
    expect(
      preferredParkingKind([openFree, puzzleMine], puzzleMine, "flat-1", "puz-2"),
    ).toBe("puzzle");
  });

  test("explains why Parking number is only None", () => {
    expect(parkingNumberHint([], "puzzle", "flat-1", "")).toContain(
      "Add parking lots in Manage",
    );
    expect(parkingNumberHint([openFree], "puzzle", "flat-1", "")).toContain(
      "Switch Parking type to Open",
    );
    expect(parkingNumberHint([puzzleTaken], "puzzle", "flat-1", "")).toContain(
      "assigned to other flats",
    );
    expect(parkingNumberHint([puzzleTaken, openFree], "puzzle", "flat-1", "")).toContain(
      "Switch to Open",
    );
    expect(preferredParkingKind([], undefined, "flat-1", "")).toBe("puzzle");
    expect(parkingNumberHint([puzzleTaken], "open", "flat-1", "")).toContain(
      "Switch Parking type to see Puzzle",
    );
  });
});
