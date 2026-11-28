import { and, count, eq, isNotNull, isNull, ne, or } from "drizzle-orm";
import type { PilotReadinessDto } from "@society-hub/types";
import { db } from "../../db/client";
import { flats, residentVehicles, residents, userRoles, users } from "../../db/schema";

export async function getPilotReadiness(tenantId: string): Promise<PilotReadinessDto> {
  const [[flatRow], [residentRow], [vehicleRow], [securityRow], [loginGapRow]] =
    await Promise.all([
      db
        .select({ total: count() })
        .from(flats)
        .where(and(eq(flats.tenantId, tenantId), eq(flats.isDeleted, false))),
      db
        .select({ total: count() })
        .from(residents)
        .where(
          and(
            eq(residents.tenantId, tenantId),
            eq(residents.isDeleted, false),
            isNotNull(residents.activeKey),
          ),
        ),
      db
        .select({ total: count() })
        .from(residentVehicles)
        .where(
          and(
            eq(residentVehicles.tenantId, tenantId),
            eq(residentVehicles.isDeleted, false),
            isNotNull(residentVehicles.registrationNumber),
            ne(residentVehicles.registrationNumber, ""),
          ),
        ),
      db
        .select({ total: count() })
        .from(userRoles)
        .where(
          and(
            eq(userRoles.tenantId, tenantId),
            eq(userRoles.role, "security"),
            eq(userRoles.isDeleted, false),
          ),
        ),
      db
        .select({ total: count() })
        .from(residents)
        .innerJoin(users, eq(users.id, residents.userId))
        .where(
          and(
            eq(residents.tenantId, tenantId),
            eq(residents.isDeleted, false),
            isNotNull(residents.activeKey),
            eq(users.isDeleted, false),
            or(isNull(users.email), eq(users.email, "")),
            isNull(users.pinHash),
          ),
        ),
    ]);

  const flatCount = Number(flatRow?.total ?? 0);
  const activeResidentCount = Number(residentRow?.total ?? 0);
  const vehicleWithPlateCount = Number(vehicleRow?.total ?? 0);
  const securityRoleCount = Number(securityRow?.total ?? 0);
  const residentsWithoutPinOrEmail = Number(loginGapRow?.total ?? 0);

  const blockers: string[] = [];
  if (flatCount < 1) blockers.push("Add at least one flat.");
  if (activeResidentCount < 1) blockers.push("Onboard active residents for each occupied flat.");
  if (vehicleWithPlateCount < 1) {
    blockers.push("Save vehicle number plates so the gate can allow entry.");
  }
  if (securityRoleCount < 1) {
    blockers.push("Assign the Security role to gate staff under Team.");
  }
  if (residentsWithoutPinOrEmail > 0) {
    blockers.push(
      `${residentsWithoutPinOrEmail} resident(s) have no email and no PIN — set a starting PIN before sharing.`,
    );
  }

  return {
    flatCount,
    activeResidentCount,
    vehicleWithPlateCount,
    securityRoleCount,
    residentsWithoutPinOrEmail,
    ready: blockers.length === 0,
    blockers,
  };
}
