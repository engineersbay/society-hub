import { describe, expect, test } from "bun:test";
import {
  assignableParkingSlots,
  compareParkingSlots,
  formatStoredParkingLabel,
  groupParkingOptions,
  matchParkingRow,
  parkingKindOf,
  parkingNumberHint,
  parkingOptionLabel,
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

  test("labels puzzle as Lot wing · number (not a flat id)", () => {
    expect(parkingSlotLabel(puzzleTaken)).toBe("Lot A · 101");
    expect(parkingSlotLabel(openFree)).toBe("Lot 12");
    expect(formatStoredParkingLabel("C-304")).toBe("Lot C · 304");
    expect(formatStoredParkingLabel("12")).toBe("Lot 12");
    expect(formatStoredParkingLabel(null)).toBe("—");
    expect(parkingOptionLabel(puzzleTaken, { scopedWing: "A" })).toBe("101");
    expect(parkingOptionLabel(puzzleTaken, { scopedWing: "B" })).toBe(
      "Lot A · 101",
    );
  });

  test("groups wing-scoped lots by hundreds for shorter menus", () => {
    const rows = [
      {
        id: "c-101",
        kind: "puzzle" as const,
        wing: "C",
        slotNumber: "101",
        flatId: null,
        flatNumber: null,
      },
      {
        id: "c-304",
        kind: "puzzle" as const,
        wing: "C",
        slotNumber: "304",
        flatId: null,
        flatNumber: null,
      },
      {
        id: "c-502",
        kind: "puzzle" as const,
        wing: "C",
        slotNumber: "502",
        flatId: null,
        flatNumber: null,
      },
    ];
    const groups = groupParkingOptions(rows, { scopedWing: "C" });
    expect(groups.map((g) => g.label)).toEqual([
      "Wing C · 100s",
      "Wing C · 300s",
      "Wing C · 500s",
    ]);
    expect(groups[1]!.slots.map((s) => s.slotNumber)).toEqual(["304"]);
    expect(groupParkingOptions([])).toEqual([]);
    const multi = groupParkingOptions([puzzleTaken, openFree, ...rows]);
    expect(multi.some((g) => g.label === "Wing A")).toBe(true);
    expect(multi.some((g) => g.label === "Open lots")).toBe(true);
    expect(multi.some((g) => g.label === "Wing C")).toBe(true);
  });

  test("matches C-304 label and pending slot id to inventory rows", () => {
    const c304 = {
      id: "lot-304",
      kind: "puzzle" as const,
      wing: "C",
      slotNumber: "304",
      flatId: "flat-c",
      flatNumber: "1302",
    };
    const rows = [puzzleTaken, openFree, c304];
    expect(matchParkingRow(rows, { parkingSlot: "C-304" })?.id).toBe("lot-304");
    expect(matchParkingRow(rows, { parkingSlot: "304", flatId: "flat-c" })?.id).toBe(
      "lot-304",
    );
    expect(
      matchParkingRow(rows, { parkingSlotId: "lot-304", parkingSlot: "304" })?.id,
    ).toBe("lot-304");
    expect(matchParkingRow(rows, { parkingSlot: "A-101" })?.id).toBe("puz-1");
    expect(matchParkingRow(rows, { parkingSlot: "A 101" })?.id).toBe("puz-1");
    expect(matchParkingRow(rows, { parkingSlot: "12" })?.id).toBe("open-1");
    expect(matchParkingRow(rows, { parkingSlot: null })).toBeUndefined();
    expect(formatStoredParkingLabel("A 101")).toBe("Lot A · 101");
    expect(formatStoredParkingLabel("C · 304")).toBe("Lot C · 304");
    // Wrong id + bare number that only matches via canonical key on open lots.
    expect(
      matchParkingRow(rows, {
        parkingSlotId: "missing",
        parkingSlot: "12",
      })?.id,
    ).toBe("open-1");
  });

  test("prefers puzzle when free puzzle lots exist and no assignment", () => {
    const freePuzzle = {
      id: "puz-free",
      kind: "puzzle" as const,
      wing: "B",
      slotNumber: "501",
      flatId: null,
      flatNumber: null,
    };
    expect(preferredParkingKind([freePuzzle], undefined, "flat-1", "")).toBe(
      "puzzle",
    );
  });

  test("hints when the other kind exists but has no free lots", () => {
    expect(parkingNumberHint([puzzleTaken], "open", "flat-1", "")).toContain(
      "Switch Parking type to see Puzzle",
    );
    expect(
      parkingNumberHint(
        [
          puzzleTaken,
          {
            id: "open-taken",
            kind: "open" as const,
            wing: null,
            slotNumber: "99",
            flatId: "other",
            flatNumber: "9",
          },
        ],
        "puzzle",
        "flat-1",
        "",
      ),
    ).toContain("Clear a lot in Manage");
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
