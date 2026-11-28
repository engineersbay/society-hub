import { describe, expect, mock, test } from "bun:test";
import { flats, residentVehicles, residents, userRoles, users } from "../../db/schema";

const counts = {
  flats: 0,
  residents: 0,
  vehicles: 0,
  security: 0,
  loginGap: 0,
};

function totalFor(table: unknown): number {
  if (table === flats) return counts.flats;
  if (table === residentVehicles) return counts.vehicles;
  if (table === userRoles) return counts.security;
  if (table === residents) return counts.residents;
  if (table === users) return counts.loginGap;
  return 0;
}

mock.module("../../db/client", () => ({
  db: {
    select: (_cols?: unknown) => ({
      from: (table: unknown) => {
        const base = {
          where: async () => [{ total: totalFor(table) }],
          innerJoin: (_joined: unknown, _on: unknown) => ({
            where: async () => [{ total: counts.loginGap }],
          }),
        };
        return base;
      },
    }),
  },
}));

const { getPilotReadiness } = await import("./pilot-readiness");

describe("getPilotReadiness", () => {
  test("reports blockers when the society is empty", async () => {
    counts.flats = 0;
    counts.residents = 0;
    counts.vehicles = 0;
    counts.security = 0;
    counts.loginGap = 0;

    const dto = await getPilotReadiness("tenant-1");
    expect(dto.ready).toBe(false);
    expect(dto.flatCount).toBe(0);
    expect(dto.blockers).toEqual([
      "Add at least one flat.",
      "Onboard active residents for each occupied flat.",
      "Save vehicle number plates so the gate can allow entry.",
      "Assign the Security role to gate staff under Team.",
    ]);
  });

  test("is ready when counts are healthy and every resident can log in", async () => {
    counts.flats = 12;
    counts.residents = 20;
    counts.vehicles = 8;
    counts.security = 2;
    counts.loginGap = 0;

    const dto = await getPilotReadiness("tenant-1");
    expect(dto).toEqual({
      flatCount: 12,
      activeResidentCount: 20,
      vehicleWithPlateCount: 8,
      securityRoleCount: 2,
      residentsWithoutPinOrEmail: 0,
      ready: true,
      blockers: [],
    });
  });

  test("flags residents who have neither email nor PIN", async () => {
    counts.flats = 1;
    counts.residents = 5;
    counts.vehicles = 1;
    counts.security = 1;
    counts.loginGap = 3;

    const dto = await getPilotReadiness("tenant-1");
    expect(dto.ready).toBe(false);
    expect(dto.residentsWithoutPinOrEmail).toBe(3);
    expect(dto.blockers).toContain(
      "3 resident(s) have no email and no PIN — set a starting PIN before sharing.",
    );
  });
});
