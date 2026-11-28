import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  normalizeRegistrationNumber,
  type Role,
  type VehicleCheckDto,
  type VehicleCheckMatchDto,
} from "@society-hub/types";
import { db } from "../../db/client";
import {
  flats,
  parkingSlots,
  residentVehicles,
  residents,
  users,
  wings,
} from "../../db/schema";
import { canSeeVehicleOwner } from "../../lib/auth-helpers";

export async function checkVehicleRegistration(opts: {
  tenantId: string;
  role: Role;
  query: string;
}): Promise<VehicleCheckDto> {
  const plate = normalizeRegistrationNumber(opts.query);
  if (plate.length < 4) {
    return { registered: false, entry: "denied", matches: [] };
  }

  const rows = await db
    .select({
      id: residentVehicles.id,
      kind: residentVehicles.kind,
      registrationNumber: residentVehicles.registrationNumber,
      vehicleSlot: residentVehicles.parkingSlot,
      flatId: flats.id,
      flatNumber: flats.number,
      flatSlot: flats.parkingSlot,
      wing: wings.name,
    })
    .from(residentVehicles)
    .innerJoin(
      residents,
      and(
        eq(residents.userId, residentVehicles.userId),
        eq(residents.tenantId, residentVehicles.tenantId),
      ),
    )
    .innerJoin(flats, eq(flats.id, residents.flatId))
    .leftJoin(wings, eq(wings.id, flats.wingId))
    .where(
      and(
        eq(residentVehicles.tenantId, opts.tenantId),
        eq(residentVehicles.isDeleted, false),
        eq(residents.isDeleted, false),
        eq(residents.tenantId, opts.tenantId),
        isNotNull(residents.activeKey),
        sql`REGEXP_REPLACE(UPPER(IFNULL(${residentVehicles.registrationNumber}, '')), '[^A-Z0-9]', '') = ${plate}`,
      ),
    );

  if (!rows.length) {
    return { registered: false, entry: "denied", matches: [] };
  }

  const reveal = canSeeVehicleOwner(opts.role);
  const flatIds = [...new Set(rows.map((row) => row.flatId))];
  const owners = reveal ? await ownersForFlats(opts.tenantId, flatIds) : new Map();
  const lots = reveal ? await slotsForFlats(opts.tenantId, flatIds) : new Map();

  const matches: VehicleCheckMatchDto[] = rows.map((row) => {
    const owner = owners.get(row.flatId);
    const slot =
      row.vehicleSlot || row.flatSlot || lots.get(row.flatId) || null;
    if (!reveal) {
      return {
        kind: row.kind,
        registrationNumber: row.registrationNumber ?? plate,
      };
    }
    return {
      kind: row.kind,
      registrationNumber: row.registrationNumber ?? plate,
      flatNumber: row.flatNumber,
      wing: row.wing,
      ownerName: owner?.name ?? null,
      ownerPhone: owner?.phone ?? null,
      parkingSlot: slot,
    };
  });

  return { registered: true, entry: "allowed", matches };
}

async function ownersForFlats(tenantId: string, flatIds: string[]) {
  const rows = await db
    .select({
      flatId: residents.flatId,
      name: users.name,
      phone: users.phone,
    })
    .from(residents)
    .innerJoin(users, eq(users.id, residents.userId))
    .where(
      and(
        eq(residents.tenantId, tenantId),
        inArray(residents.flatId, flatIds),
        eq(residents.isOwner, true),
        eq(residents.isDeleted, false),
        isNotNull(residents.activeKey),
      ),
    );
  return new Map(rows.map((row) => [row.flatId, row]));
}

async function slotsForFlats(tenantId: string, flatIds: string[]) {
  const rows = await db
    .select({
      flatId: parkingSlots.flatId,
      kind: parkingSlots.kind,
      wing: parkingSlots.wing,
      slotNumber: parkingSlots.slotNumber,
    })
    .from(parkingSlots)
    .where(
      and(
        eq(parkingSlots.tenantId, tenantId),
        inArray(parkingSlots.flatId, flatIds),
        eq(parkingSlots.isDeleted, false),
      ),
    );
  const map = new Map<string, string>();
  for (const row of rows) {
    if (!row.flatId || map.has(row.flatId)) continue;
    const label = [row.kind, row.wing, row.slotNumber].filter(Boolean).join(" ");
    map.set(row.flatId, label);
  }
  return map;
}

export function plateLast4(raw: string) {
  const plate = normalizeRegistrationNumber(raw);
  return plate.slice(-4);
}
