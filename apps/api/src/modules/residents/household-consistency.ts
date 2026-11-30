import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../db/client";
import {
  flats,
  parkingSlots,
  residentFamilyMembers,
  residents,
  users,
} from "../../db/schema";
import type { ResidentFamilyMemberDto } from "@society-hub/types";
import { listFamilyMembers } from "./repository";

export type AgeBucket = "adult" | "child" | "senior";

export type HouseholdAgeCounts = {
  adultCount: number;
  childCount: number;
  seniorCitizenCount: number;
};

const SENIOR_AGE = 60;
const CHILD_AGE = 18;

/** Pure age bucket from optional DOB (YYYY-MM-DD) and optional family relationship. */
export function ageBucketForPerson(opts: {
  dateOfBirth?: string | null;
  relationship?: string | null;
  asOf?: Date;
}): AgeBucket {
  const asOf = opts.asOf ?? new Date();
  const dob = opts.dateOfBirth?.trim();
  if (dob && /^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    const [y, m, d] = dob.split("-").map(Number);
    const born = new Date(y!, m! - 1, d!);
    let age = asOf.getFullYear() - born.getFullYear();
    const md = asOf.getMonth() - born.getMonth();
    if (md < 0 || (md === 0 && asOf.getDate() < born.getDate())) age -= 1;
    if (age >= 0 && age < CHILD_AGE) return "child";
    if (age >= SENIOR_AGE) return "senior";
    return "adult";
  }
  if (opts.relationship === "child") return "child";
  return "adult";
}

export function sumAgeBuckets(buckets: AgeBucket[]): HouseholdAgeCounts {
  let adultCount = 0;
  let childCount = 0;
  let seniorCitizenCount = 0;
  for (const b of buckets) {
    if (b === "child") childCount += 1;
    else if (b === "senior") seniorCitizenCount += 1;
    else adultCount += 1;
  }
  return { adultCount, childCount, seniorCitizenCount };
}

/**
 * Canonical parking label for a flat: inventory row wins over denormalized varchar.
 * Returns wing-prefixed form for puzzle lots (`C-304`) so Admin/Resident match.
 */
export function canonicalParkingLabel(slot: {
  kind: string;
  wing: string | null;
  slotNumber: string;
}): string {
  if (slot.kind === "puzzle" && slot.wing?.trim()) {
    return `${slot.wing.trim().toUpperCase()}-${slot.slotNumber.trim()}`;
  }
  return slot.slotNumber.trim();
}

export async function resolveParkingSlotForFlat(
  tenantId: string,
  flatId: string,
  fallback: string | null | undefined,
): Promise<string | null> {
  const [assigned] = await db
    .select({
      kind: parkingSlots.kind,
      wing: parkingSlots.wing,
      slotNumber: parkingSlots.slotNumber,
    })
    .from(parkingSlots)
    .where(
      and(
        eq(parkingSlots.tenantId, tenantId),
        eq(parkingSlots.flatId, flatId),
        eq(parkingSlots.isDeleted, false),
      ),
    )
    .limit(1);
  if (assigned) return canonicalParkingLabel(assigned);
  return fallback?.trim() || null;
}

/** Named family for every active occupancy on the flat (Admin + Resident same list). */
export async function listFamilyMembersForFlat(
  tenantId: string,
  flatId: string,
): Promise<ResidentFamilyMemberDto[]> {
  const occupancy = await db
    .select({ id: residents.id })
    .from(residents)
    .where(
      and(
        eq(residents.tenantId, tenantId),
        eq(residents.flatId, flatId),
        eq(residents.isDeleted, false),
        isNotNull(residents.activeKey),
      ),
    );
  if (occupancy.length === 0) return [];
  const ids = occupancy.map((r) => r.id);
  const nested = await Promise.all(
    ids.map((residentId) => listFamilyMembers(tenantId, residentId)),
  );
  const seen = new Set<string>();
  const out: ResidentFamilyMemberDto[] = [];
  for (const list of nested) {
    for (const member of list) {
      if (seen.has(member.id)) continue;
      seen.add(member.id);
      out.push(member);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function computeFlatAgeCounts(
  tenantId: string,
  flatId: string,
): Promise<HouseholdAgeCounts> {
  const occupants = await db
    .select({
      userId: residents.userId,
      phone: users.phone,
      dateOfBirth: users.dateOfBirth,
    })
    .from(residents)
    .innerJoin(users, eq(users.id, residents.userId))
    .where(
      and(
        eq(residents.tenantId, tenantId),
        eq(residents.flatId, flatId),
        eq(residents.isDeleted, false),
        isNotNull(residents.activeKey),
      ),
    );

  const occupancyIds = await db
    .select({ id: residents.id })
    .from(residents)
    .where(
      and(
        eq(residents.tenantId, tenantId),
        eq(residents.flatId, flatId),
        eq(residents.isDeleted, false),
        isNotNull(residents.activeKey),
      ),
    );

  const buckets: AgeBucket[] = occupants.map((o) =>
    ageBucketForPerson({ dateOfBirth: o.dateOfBirth }),
  );

  const countedUserIds = new Set(occupants.map((o) => o.userId));
  const countedPhones = new Set(
    occupants.map((o) => (o.phone ?? "").replace(/\D/g, "")).filter(Boolean),
  );

  if (occupancyIds.length > 0) {
    const named = await db
      .select({
        relationship: residentFamilyMembers.relationship,
        phone: residentFamilyMembers.phone,
        dateOfBirth: residentFamilyMembers.dateOfBirth,
        linkedUserId: residentFamilyMembers.linkedUserId,
      })
      .from(residentFamilyMembers)
      .where(
        and(
          eq(residentFamilyMembers.tenantId, tenantId),
          eq(residentFamilyMembers.isDeleted, false),
          inArray(
            residentFamilyMembers.residentId,
            occupancyIds.map((r) => r.id),
          ),
        ),
      );

    for (const member of named) {
      if (member.linkedUserId && countedUserIds.has(member.linkedUserId)) {
        continue;
      }
      const phone = (member.phone ?? "").replace(/\D/g, "");
      if (phone && countedPhones.has(phone)) continue;
      buckets.push(
        ageBucketForPerson({
          dateOfBirth: member.dateOfBirth,
          relationship: member.relationship,
        }),
      );
      if (member.linkedUserId) countedUserIds.add(member.linkedUserId);
      if (phone) countedPhones.add(phone);
    }
  }

  return sumAgeBuckets(buckets);
}

export async function persistFlatAgeCounts(opts: {
  tenantId: string;
  flatId: string;
  counts: HouseholdAgeCounts;
  actorUserId: string;
}): Promise<void> {
  await db
    .update(flats)
    .set({
      adultCount: opts.counts.adultCount,
      childCount: opts.counts.childCount,
      seniorCitizenCount: opts.counts.seniorCitizenCount,
      updatedBy: opts.actorUserId,
    })
    .where(
      and(
        eq(flats.id, opts.flatId),
        eq(flats.tenantId, opts.tenantId),
        eq(flats.isDeleted, false),
      ),
    );
}

/** Recompute from people and write flats.* — call after family / household membership changes. */
export async function syncFlatAgeCountsFromHousehold(opts: {
  tenantId: string;
  flatId: string;
  actorUserId: string;
}): Promise<HouseholdAgeCounts> {
  const counts = await computeFlatAgeCounts(opts.tenantId, opts.flatId);
  await persistFlatAgeCounts({ ...opts, counts });
  return counts;
}

/**
 * Heal stale zeros: when the flat has people but all age counts are 0, persist derived counts
 * so Admin and Resident stop showing Adults 0 next to Family (1).
 */
export async function healFlatAgeCountsIfEmpty(opts: {
  tenantId: string;
  flatId: string;
  actorUserId: string;
  stored: HouseholdAgeCounts;
}): Promise<HouseholdAgeCounts> {
  const storedTotal =
    opts.stored.adultCount +
    opts.stored.childCount +
    opts.stored.seniorCitizenCount;
  if (storedTotal > 0) return opts.stored;
  const computed = await computeFlatAgeCounts(opts.tenantId, opts.flatId);
  const computedTotal =
    computed.adultCount + computed.childCount + computed.seniorCitizenCount;
  if (computedTotal === 0) return opts.stored;
  await persistFlatAgeCounts({
    tenantId: opts.tenantId,
    flatId: opts.flatId,
    counts: computed,
    actorUserId: opts.actorUserId,
  });
  return computed;
}

/** Keep denormalized flats.parking_slot aligned with inventory assignment. */
export async function syncFlatParkingLabelFromInventory(opts: {
  tenantId: string;
  flatId: string;
  actorUserId: string;
}): Promise<string | null> {
  const label = await resolveParkingSlotForFlat(opts.tenantId, opts.flatId, null);
  if (label == null) return null;
  const [flat] = await db
    .select({ parkingSlot: flats.parkingSlot })
    .from(flats)
    .where(
      and(
        eq(flats.id, opts.flatId),
        eq(flats.tenantId, opts.tenantId),
        eq(flats.isDeleted, false),
      ),
    )
    .limit(1);
  if (!flat) return label;
  if ((flat.parkingSlot ?? null) === label) return label;
  await db
    .update(flats)
    .set({ parkingSlot: label, updatedBy: opts.actorUserId })
    .where(eq(flats.id, opts.flatId));
  return label;
}
