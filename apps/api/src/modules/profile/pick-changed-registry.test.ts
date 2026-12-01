import { describe, expect, test } from "bun:test";
import { pickChangedRegistry } from "./pick-changed-registry";

describe("pickChangedRegistry", () => {
  test("keeps only fields that differ from live values", () => {
    const changed = pickChangedRegistry(
      {
        pngGasConnection: false,
        adultCount: 2,
        childCount: 0,
        emergencyContact: "8779798677",
        parkingSlot: "304",
        parkingSlotId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        vehicles: [
          {
            kind: "two_wheeler",
            registrationNumber: "MH04GA5932",
            parkingPurchased: false,
            parkingSlot: null,
          },
          {
            kind: "four_wheeler",
            registrationNumber: "MH01CH0245",
            parkingPurchased: false,
            parkingSlot: "C-304",
          },
        ],
      },
      {
        pngGasConnection: true,
        adultCount: 2,
        childCount: 0,
        emergencyContact: "8779798677",
        parkingSlot: "C-304",
        parkingSlotId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        vehicles: [
          {
            kind: "four_wheeler",
            registrationNumber: "MH01CH0245",
            parkingPurchased: false,
            parkingSlot: "C-304",
          },
          {
            kind: "two_wheeler",
            registrationNumber: "MH04GA5932",
            parkingPurchased: false,
            parkingSlot: null,
          },
        ],
      },
    );

    expect(changed).toEqual({ pngGasConnection: false });
  });

  test("drops parking label drift when parking lot id is unchanged", () => {
    const changed = pickChangedRegistry(
      {
        parkingSlot: "304",
        parkingSlotId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      },
      {
        parkingSlot: "C-304",
        parkingSlotId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      },
    );

    expect(changed).toEqual({});
  });
});
