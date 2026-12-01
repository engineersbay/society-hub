import { describe, expect, test } from "bun:test";
import {
  formatProposedValue,
  kindLabel,
  profileChangeDetailRows,
  profileFieldUnchanged,
} from "./profile-change-details";

describe("profileChangeDetailRows", () => {
  test("shows current → proposed for profile fields", () => {
    const rows = profileChangeDetailRows({
      kind: "profile",
      proposed: {
        adultCount: 2,
        childCount: 1,
        pngGasConnection: true,
        parkingSlot: "A-101",
        parkingSlotId: "11111111-1111-1111-1111-111111111111",
        emergencyContact: "Aai 98000",
        vehicles: [
          {
            kind: "four_wheeler",
            registrationNumber: "MH12AB1234",
            parkingPurchased: false,
            parkingSlot: "A-101",
          },
        ],
      },
      current: {
        adultCount: 0,
        childCount: 0,
        pngGasConnection: false,
        parkingSlot: null,
        emergencyContact: null,
        vehicles: [],
      },
    });

    expect(rows.find((r) => r.key === "parkingSlotId")).toBeUndefined();
    expect(rows).toContainEqual({
      key: "adultCount",
      label: "Adults",
      current: "0",
      proposed: "2",
    });
    expect(rows).toContainEqual({
      key: "pngGasConnection",
      label: "PNG gas",
      current: "No",
      proposed: "Yes",
    });
    expect(rows.find((r) => r.key === "vehicles")?.proposed).toContain("MH12AB1234");
    expect(rows.find((r) => r.key === "emergencyContact")).toMatchObject({
      current: "—",
      proposed: "Aai 98000",
    });
  });

  test("lists only fields that actually changed", () => {
    const rows = profileChangeDetailRows({
      kind: "profile",
      proposed: {
        dateOfBirth: null,
        emergencyContact: "8779798677",
        pngGasConnection: false,
        adultCount: 2,
        childCount: 0,
        seniorCitizenCount: 0,
        parkingSlot: "C-304",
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
      current: {
        dateOfBirth: null,
        emergencyContact: "8779798677",
        pngGasConnection: true,
        adultCount: 2,
        childCount: 0,
        seniorCitizenCount: 0,
        parkingSlot: "C-304",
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
    });

    expect(rows).toEqual([
      {
        key: "pngGasConnection",
        label: "PNG gas",
        current: "Yes",
        proposed: "No",
      },
    ]);
  });

  test("treats reordered vehicles as unchanged", () => {
    expect(
      profileFieldUnchanged(
        "vehicles",
        [
          { kind: "two_wheeler", registrationNumber: "MH04MK3942", parkingPurchased: false },
          { kind: "four_wheeler", registrationNumber: "MH01CH0245", parkingPurchased: false },
        ],
        [
          { kind: "four_wheeler", registrationNumber: "MH01CH0245", parkingPurchased: false },
          { kind: "two_wheeler", registrationNumber: "MH04MK3942", parkingPurchased: false },
        ],
      ),
    ).toBe(true);
  });

  test("formats household add rows", () => {
    const rows = profileChangeDetailRows({
      kind: "household_add",
      proposed: {
        name: "Trupti",
        phone: "8779798677",
        email: null,
        dateOfBirth: "1992-04-15",
      },
      current: null,
    });
    expect(kindLabel("household_add")).toBe("Add family member");
    expect(rows[0]).toMatchObject({ label: "Name", proposed: "Trupti" });
    expect(rows[1]).toMatchObject({ label: "Mobile", proposed: "8779798677" });
    expect(rows.find((r) => r.key === "dateOfBirth")).toMatchObject({
      proposed: "1992-04-15",
    });
  });

  test("formats household update with previous vs new", () => {
    const rows = profileChangeDetailRows({
      kind: "household_update",
      proposed: { name: "Trupti S", phone: "9000000000", email: "t@example.com" },
      current: { name: "Trupti", phone: "8779798677", email: null },
    });
    expect(rows.find((r) => r.key === "name")).toMatchObject({
      current: "Trupti",
      proposed: "Trupti S",
    });
    expect(rows.find((r) => r.key === "email")).toMatchObject({
      current: "—",
      proposed: "t@example.com",
    });
  });

  test("includes date of birth on profile rows", () => {
    const rows = profileChangeDetailRows({
      kind: "profile",
      proposed: { dateOfBirth: "1988-01-02" },
      current: { dateOfBirth: null },
    });
    expect(rows).toContainEqual({
      key: "dateOfBirth",
      label: "Date of birth",
      current: "—",
      proposed: "1988-01-02",
    });
  });

  test("formatProposedValue handles empty vehicles", () => {
    expect(formatProposedValue("vehicles", [])).toBe("None");
  });

  test("formatProposedValue stringifies unknown objects", () => {
    expect(formatProposedValue("custom", { a: 1 })).toBe('{"a":1}');
  });

  test("kindLabel covers all change kinds", () => {
    expect(kindLabel("profile")).toBe("Profile / household details");
    expect(kindLabel("household_update")).toBe("Update family member");
    expect(kindLabel("household_remove")).toBe("Remove family member");
  });

  test("formats household remove with previous name when available", () => {
    const rows = profileChangeDetailRows({
      kind: "household_remove",
      proposed: { userId: "u1", name: "Child" },
      current: { name: "Child", phone: "9000000000" },
    });
    expect(rows[0]).toMatchObject({
      label: "Member to remove",
      current: "Child",
      proposed: "Child",
    });
  });

  test("formats household remove using userId when name missing", () => {
    const rows = profileChangeDetailRows({
      kind: "household_remove",
      proposed: { userId: "user-123" },
      current: null,
    });
    expect(rows[0]?.proposed).toBe("user-123");
  });
});
