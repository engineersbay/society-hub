import { and, count, desc, eq, isNotNull } from "drizzle-orm";
import type { z } from "zod";
import type {
  Paginated,
  ProfileChangeRequestDto,
  ProfileChangeRequestKind,
} from "@society-hub/types";
import type { updateResidentProfileSchema } from "@society-hub/validation";
import { db } from "../../db/client";
import {
  flats,
  parkingSlots,
  profileChangeRequests,
  residentProfiles,
  residentVehicles,
  residents,
  users,
} from "../../db/schema";
import { ActivityType, AuditEntity, recordAudit } from "../../lib/audit";
import { AppError } from "../../lib/errors";
import { notifyUser } from "../../lib/notify";
import { applyResidentProfilePatch } from "./apply-patch";
import { upsertProfile } from "./upsert-profile";
import { onboardResidentIntoTenant } from "../admin/onboard-resident";
import { removeResidentFromTenant } from "../admin/remove-resident";

type ProfilePatch = z.infer<typeof updateResidentProfileSchema>;

const REGISTRY_KEYS: (keyof ProfilePatch)[] = [
  "name",
  "dateOfBirth",
  "emergencyContact",
  "emergencyContactName",
  "emergencyContactRelation",
  "emergencyContactPhone",
  "vehicleNumber",
  "vehicles",
  "pngGasConnection",
  "adultCount",
  "childCount",
  "seniorCitizenCount",
  "parkingSlot",
  "parkingSlotId",
];

export function splitProfilePatch(patch: ProfilePatch): {
  immediate: ProfilePatch;
  registry: ProfilePatch;
} {
  const immediate: ProfilePatch = {};
  const registry: ProfilePatch = {};
  if (patch.communicationPreferences !== undefined) {
    immediate.communicationPreferences = patch.communicationPreferences;
  }
  for (const key of REGISTRY_KEYS) {
    if (patch[key] !== undefined) {
      (registry as Record<string, unknown>)[key] = patch[key];
    }
  }
  return { immediate, registry };
}

export function hasRegistryFields(patch: ProfilePatch): boolean {
  return REGISTRY_KEYS.some((k) => patch[k] !== undefined);
}

function vehicleSignatures(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => {
      if (!row || typeof row !== "object") return String(row);
      const v = row as Record<string, unknown>;
      return [
        String(v.kind ?? ""),
        String(v.registrationNumber ?? "").trim().toUpperCase(),
        v.parkingPurchased ? "1" : "0",
        String(v.parkingSlot ?? "").trim(),
      ].join("|");
    })
    .filter(Boolean)
    .sort();
}

function registryValueEqual(key: string, current: unknown, proposed: unknown): boolean {
  if (key === "vehicles") {
    const a = vehicleSignatures(current);
    const b = vehicleSignatures(proposed);
    return a.length === b.length && a.every((sig, i) => sig === b[i]);
  }
  if (typeof current === "boolean" || typeof proposed === "boolean") {
    return Boolean(current) === Boolean(proposed);
  }
  if (typeof current === "number" || typeof proposed === "number") {
    return Number(current ?? 0) === Number(proposed ?? 0);
  }
  const cur =
    current === null || current === undefined || current === ""
      ? ""
      : String(current).trim();
  const next =
    proposed === null || proposed === undefined || proposed === ""
      ? ""
      : String(proposed).trim();
  return cur === next;
}

/** Drop keys that match live values so staff only see/apply real edits. */
export function pickChangedRegistry(
  registry: ProfilePatch,
  current: Record<string, unknown>,
): ProfilePatch {
  const out: ProfilePatch = {};
  for (const key of REGISTRY_KEYS) {
    if (registry[key] === undefined) continue;
    if (registryValueEqual(key, current[key], registry[key])) continue;
    (out as Record<string, unknown>)[key] = registry[key];
  }
  // Parking label often drifts (C-304 vs 304) while the lot id is unchanged.
  if (
    out.parkingSlot !== undefined &&
    out.parkingSlotId === undefined &&
    registry.parkingSlotId !== undefined &&
    registryValueEqual("parkingSlotId", current.parkingSlotId, registry.parkingSlotId)
  ) {
    delete out.parkingSlot;
  }
  return out;
}

function toDto(
  row: typeof profileChangeRequests.$inferSelect,
  extra?: Partial<ProfileChangeRequestDto>,
): ProfileChangeRequestDto {
  let proposed: Record<string, unknown> = {};
  try {
    proposed = JSON.parse(row.proposedJson) as Record<string, unknown>;
  } catch {
    proposed = {};
  }
  return {
    id: row.id,
    kind: row.kind as ProfileChangeRequestKind,
    status: row.status,
    proposed,
    reviewNote: row.reviewNote,
    createdAt: row.createdAt,
    reviewedAt: row.reviewedAt,
    ...extra,
  };
}

export async function findPendingChangeRequest(
  tenantId: string,
  userId: string,
  kind: ProfileChangeRequestKind = "profile",
): Promise<ProfileChangeRequestDto | null> {
  const [row] = await db
    .select()
    .from(profileChangeRequests)
    .where(
      and(
        eq(profileChangeRequests.tenantId, tenantId),
        eq(profileChangeRequests.userId, userId),
        eq(profileChangeRequests.kind, kind),
        eq(profileChangeRequests.status, "pending"),
        eq(profileChangeRequests.isDeleted, false),
        isNotNull(profileChangeRequests.pendingKey),
      ),
    )
    .limit(1);
  return row ? toDto(row) : null;
}

async function findLiveMembership(tenantId: string, userId: string) {
  const [row] = await db
    .select()
    .from(residents)
    .where(
      and(
        eq(residents.tenantId, tenantId),
        eq(residents.userId, userId),
        eq(residents.isDeleted, false),
        isNotNull(residents.activeKey),
      ),
    )
    .orderBy(desc(residents.isPrimary), desc(residents.moveInDate))
    .limit(1);
  return row ?? null;
}

/** Validate registry patch can be applied later (quota / linked flat). */
export async function assertRegistryPatchValid(
  tenantId: string,
  userId: string,
  registry: ProfilePatch,
) {
  const touchesHousehold =
    registry.pngGasConnection !== undefined ||
    registry.adultCount !== undefined ||
    registry.childCount !== undefined ||
    registry.seniorCitizenCount !== undefined ||
    registry.parkingSlot !== undefined ||
    registry.parkingSlotId !== undefined ||
    registry.vehicles !== undefined;

  const membership = await findLiveMembership(tenantId, userId);
  if (touchesHousehold && !membership) {
    throw new AppError(
      400,
      "no_flat",
      "Ask an admin to onboard you to a flat before updating PNG, family counts, or vehicles.",
    );
  }

  // Dry-run vehicle quota via apply path helpers without writing: reuse apply's assert.
  if (registry.vehicles !== undefined && membership) {
    const { assertHouseholdVehicleQuota } = await import(
      "../admin/onboard-resident"
    );
    await assertHouseholdVehicleQuota({
      tenantId,
      flatId: membership.flatId,
      userId,
      incoming: registry.vehicles.map((v) => ({
        kind: v.kind,
        registrationNumber: v.registrationNumber,
        parkingPurchased: v.parkingPurchased,
        parkingSlot: v.parkingSlot,
      })),
    });
  }
}

export async function submitProfileChangeRequest(input: {
  tenantId: string;
  userId: string;
  registry: ProfilePatch;
}): Promise<ProfileChangeRequestDto> {
  await assertRegistryPatchValid(input.tenantId, input.userId, input.registry);
  const membership = await findLiveMembership(input.tenantId, input.userId);
  const live = await currentSnapshotForProposed(
    input.tenantId,
    input.userId,
    input.registry as Record<string, unknown>,
  );
  const registry = pickChangedRegistry(input.registry, live);
  if (!hasRegistryFields(registry)) {
    throw new AppError(
      400,
      "no_changes",
      "Nothing changed to submit for approval.",
    );
  }

  const [existing] = await db
    .select()
    .from(profileChangeRequests)
    .where(
      and(
        eq(profileChangeRequests.tenantId, input.tenantId),
        eq(profileChangeRequests.userId, input.userId),
        eq(profileChangeRequests.kind, "profile"),
        eq(profileChangeRequests.status, "pending"),
        eq(profileChangeRequests.isDeleted, false),
        isNotNull(profileChangeRequests.pendingKey),
      ),
    )
    .limit(1);

  const proposedJson = JSON.stringify(registry);

  if (existing) {
    await db
      .update(profileChangeRequests)
      .set({
        proposedJson,
        residentId: membership?.id ?? existing.residentId,
        flatId: membership?.flatId ?? existing.flatId,
        updatedBy: input.userId,
      })
      .where(eq(profileChangeRequests.id, existing.id));
    await recordAudit({
      tenantId: input.tenantId,
      actorUserId: input.userId,
      action: ActivityType.PROFILE_CHANGE_SUBMITTED,
      entityType: AuditEntity.PROFILE_CHANGE_REQUEST,
      entityId: existing.id,
      message: "Updated pending profile change request",
    });
    const [row] = await db
      .select()
      .from(profileChangeRequests)
      .where(eq(profileChangeRequests.id, existing.id))
      .limit(1);
    return toDto(row!);
  }

  const id = crypto.randomUUID();
  await db.insert(profileChangeRequests).values({
    id,
    tenantId: input.tenantId,
    userId: input.userId,
    residentId: membership?.id ?? null,
    flatId: membership?.flatId ?? null,
    kind: "profile",
    status: "pending",
    proposedJson,
    pendingKey: "Y",
    createdBy: input.userId,
    updatedBy: input.userId,
  });
  await recordAudit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    action: ActivityType.PROFILE_CHANGE_SUBMITTED,
    entityType: AuditEntity.PROFILE_CHANGE_REQUEST,
    entityId: id,
    message: "Submitted profile change for approval",
  });
  const [row] = await db
    .select()
    .from(profileChangeRequests)
    .where(eq(profileChangeRequests.id, id))
    .limit(1);
  return toDto(row!);
}

export async function submitHouseholdChangeRequest(input: {
  tenantId: string;
  userId: string;
  kind: "household_add" | "household_update" | "household_remove";
  proposed: Record<string, unknown>;
}): Promise<ProfileChangeRequestDto> {
  const membership = await findLiveMembership(input.tenantId, input.userId);
  if (!membership) {
    throw new AppError(400, "no_flat", "You are not linked to a flat");
  }
  // Household kinds allow several pending rows (pending_key left NULL).
  const id = crypto.randomUUID();
  await db.insert(profileChangeRequests).values({
    id,
    tenantId: input.tenantId,
    userId: input.userId,
    residentId: membership.id,
    flatId: membership.flatId,
    kind: input.kind,
    status: "pending",
    proposedJson: JSON.stringify(input.proposed),
    pendingKey: null,
    createdBy: input.userId,
    updatedBy: input.userId,
  });
  await recordAudit({
    tenantId: input.tenantId,
    actorUserId: input.userId,
    action: ActivityType.PROFILE_CHANGE_SUBMITTED,
    entityType: AuditEntity.PROFILE_CHANGE_REQUEST,
    entityId: id,
    message: `Submitted ${input.kind} for approval`,
  });
  const [row] = await db
    .select()
    .from(profileChangeRequests)
    .where(eq(profileChangeRequests.id, id))
    .limit(1);
  return toDto(row!);
}

/** Live values for proposed keys so staff can compare before approve. */
async function currentSnapshotForProposed(
  tenantId: string,
  userId: string,
  proposed: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const keys = Object.keys(proposed);
  if (keys.length === 0) return {};

  const needsUser = keys.includes("name") || keys.includes("dateOfBirth");
  const needsProfile = keys.some((k) =>
    [
      "emergencyContact",
      "emergencyContactName",
      "emergencyContactRelation",
      "emergencyContactPhone",
      "vehicleNumber",
    ].includes(k),
  );
  const needsFlat = keys.some((k) =>
    [
      "pngGasConnection",
      "adultCount",
      "childCount",
      "seniorCitizenCount",
      "parkingSlot",
      "parkingSlotId",
    ].includes(k),
  );
  const needsVehicles = keys.includes("vehicles");

  const [[user], [profile], membership, vehicles] = await Promise.all([
    needsUser
      ? db
          .select({ name: users.name, dateOfBirth: users.dateOfBirth })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
      : Promise.resolve(
          [] as Array<{ name: string | null; dateOfBirth: string | null }>,
        ),
    needsProfile
      ? db
          .select()
          .from(residentProfiles)
          .where(
            and(
              eq(residentProfiles.tenantId, tenantId),
              eq(residentProfiles.userId, userId),
              eq(residentProfiles.isDeleted, false),
            ),
          )
          .limit(1)
      : Promise.resolve([] as Array<typeof residentProfiles.$inferSelect>),
    needsFlat || needsVehicles
      ? findLiveMembership(tenantId, userId)
      : Promise.resolve(null),
    needsVehicles
      ? db
          .select({
            kind: residentVehicles.kind,
            registrationNumber: residentVehicles.registrationNumber,
            parkingPurchased: residentVehicles.parkingPurchased,
            parkingSlot: residentVehicles.parkingSlot,
          })
          .from(residentVehicles)
          .where(
            and(
              eq(residentVehicles.tenantId, tenantId),
              eq(residentVehicles.userId, userId),
              eq(residentVehicles.isDeleted, false),
            ),
          )
      : Promise.resolve([]),
  ]);

  const [flat] =
    needsFlat && membership
      ? await db
          .select({
            pngGasConnection: flats.pngGasConnection,
            adultCount: flats.adultCount,
            childCount: flats.childCount,
            seniorCitizenCount: flats.seniorCitizenCount,
            parkingSlot: flats.parkingSlot,
          })
          .from(flats)
          .where(and(eq(flats.id, membership.flatId), eq(flats.isDeleted, false)))
          .limit(1)
      : [];

  const [assignedLot] =
    keys.includes("parkingSlotId") && membership
      ? await db
          .select({ id: parkingSlots.id })
          .from(parkingSlots)
          .where(
            and(
              eq(parkingSlots.tenantId, tenantId),
              eq(parkingSlots.flatId, membership.flatId),
              eq(parkingSlots.isDeleted, false),
            ),
          )
          .limit(1)
      : [];

  const current: Record<string, unknown> = {};
  for (const key of keys) {
    if (key === "name") current.name = user?.name ?? null;
    else if (key === "dateOfBirth")
      current.dateOfBirth = user?.dateOfBirth ?? null;
    else if (key === "emergencyContact")
      current.emergencyContact = profile?.emergencyContact ?? null;
    else if (key === "emergencyContactName")
      current.emergencyContactName = profile?.emergencyContactName ?? null;
    else if (key === "emergencyContactRelation")
      current.emergencyContactRelation = profile?.emergencyContactRelation ?? null;
    else if (key === "emergencyContactPhone")
      current.emergencyContactPhone = profile?.emergencyContactPhone ?? null;
    else if (key === "vehicleNumber")
      current.vehicleNumber = profile?.vehicleNumber ?? null;
    else if (key === "pngGasConnection")
      current.pngGasConnection = Boolean(flat?.pngGasConnection);
    else if (key === "adultCount") current.adultCount = Number(flat?.adultCount ?? 0);
    else if (key === "childCount") current.childCount = Number(flat?.childCount ?? 0);
    else if (key === "seniorCitizenCount")
      current.seniorCitizenCount = Number(flat?.seniorCitizenCount ?? 0);
    else if (key === "parkingSlot") current.parkingSlot = flat?.parkingSlot ?? null;
    else if (key === "parkingSlotId") current.parkingSlotId = assignedLot?.id ?? null;
    else if (key === "vehicles") {
      current.vehicles = vehicles.map((v) => ({
        kind: v.kind,
        registrationNumber: v.registrationNumber,
        parkingPurchased: Boolean(v.parkingPurchased),
        parkingSlot: v.parkingSlot,
      }));
    }
  }
  return current;
}

export async function listProfileChangeRequests(input: {
  tenantId: string;
  status: "pending" | "approved" | "rejected";
  page: number;
  limit: number;
}): Promise<Paginated<ProfileChangeRequestDto>> {
  const where = and(
    eq(profileChangeRequests.tenantId, input.tenantId),
    eq(profileChangeRequests.status, input.status),
    eq(profileChangeRequests.isDeleted, false),
  );
  const [totalRow] = await db
    .select({ c: count() })
    .from(profileChangeRequests)
    .where(where);
  const rows = await db
    .select({
      req: profileChangeRequests,
      name: users.name,
      flatNumber: flats.number,
    })
    .from(profileChangeRequests)
    .leftJoin(users, eq(users.id, profileChangeRequests.userId))
    .leftJoin(flats, eq(flats.id, profileChangeRequests.flatId))
    .where(where)
    .orderBy(desc(profileChangeRequests.createdAt))
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const items = await Promise.all(
    rows.map(async (r) => {
      const dto = toDto(r.req, {
        userId: r.req.userId,
        requesterName: r.name,
        flatNumber: r.flatNumber,
      });
      if (dto.kind === "profile") {
        dto.current = await currentSnapshotForProposed(
          input.tenantId,
          r.req.userId,
          dto.proposed,
        );
      } else if (
        dto.kind === "household_update" ||
        dto.kind === "household_remove"
      ) {
        const memberId =
          typeof dto.proposed.userId === "string" ? dto.proposed.userId : null;
        if (memberId) {
          const [member] = await db
            .select({
              name: users.name,
              phone: users.phone,
              email: users.email,
              dateOfBirth: users.dateOfBirth,
            })
            .from(users)
            .where(eq(users.id, memberId))
            .limit(1);
          dto.current = member
            ? {
                name: member.name,
                phone: member.phone,
                email: member.email,
                dateOfBirth: member.dateOfBirth,
                userId: memberId,
              }
            : null;
          if (
            dto.kind === "household_remove" &&
            member?.name &&
            dto.proposed.name === undefined
          ) {
            dto.proposed = { ...dto.proposed, name: member.name };
          }
        } else {
          dto.current = null;
        }
      } else {
        dto.current = null;
      }
      return dto;
    }),
  );

  return {
    items,
    page: input.page,
    limit: input.limit,
    total: Number(totalRow?.c ?? 0),
  };
}

async function loadRequest(tenantId: string, id: string) {
  const [row] = await db
    .select()
    .from(profileChangeRequests)
    .where(
      and(
        eq(profileChangeRequests.id, id),
        eq(profileChangeRequests.tenantId, tenantId),
        eq(profileChangeRequests.isDeleted, false),
      ),
    )
    .limit(1);
  if (!row) throw new AppError(404, "not_found", "Change request not found");
  return row;
}

export async function approveProfileChangeRequest(input: {
  tenantId: string;
  actorUserId: string;
  requestId: string;
  note?: string | null;
}): Promise<ProfileChangeRequestDto> {
  const row = await loadRequest(input.tenantId, input.requestId);
  if (row.status !== "pending") {
    throw new AppError(400, "not_pending", "Only pending requests can be approved");
  }

  const proposed = JSON.parse(row.proposedJson) as Record<string, unknown>;
  const now = new Date().toISOString().replace("T", " ").replace("Z", "");

  if (row.kind === "profile") {
    const patch = proposed as ProfilePatch;
    const userPatch: Partial<typeof users.$inferInsert> = {};
    if (patch.name !== undefined) userPatch.name = patch.name;
    if (patch.dateOfBirth !== undefined) userPatch.dateOfBirth = patch.dateOfBirth;
    if (Object.keys(userPatch).length > 0) {
      await db
        .update(users)
        .set({ ...userPatch, updatedBy: input.actorUserId })
        .where(eq(users.id, row.userId));
    }
    await applyResidentProfilePatch(input.tenantId, row.userId, patch);
    if (
      patch.emergencyContactName !== undefined ||
      patch.emergencyContactRelation !== undefined ||
      patch.emergencyContactPhone !== undefined
    ) {
      await upsertProfile(input.tenantId, row.userId, patch);
    }
  } else if (row.kind === "household_add" || row.kind === "household_update") {
    if (!row.flatId) {
      throw new AppError(400, "no_flat", "Change request has no flat");
    }
    await onboardResidentIntoTenant({
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      name: String(proposed.name ?? ""),
      phone: String(proposed.phone ?? "").replace(/\D/g, "") || null,
      email: (proposed.email as string | null | undefined) ?? null,
      dateOfBirth:
        (proposed.dateOfBirth as string | null | undefined) ?? undefined,
      flatId: row.flatId,
      isOwner: false,
      ...(row.kind === "household_update"
        ? { editUserId: String(proposed.userId ?? "") }
        : {}),
    });
    const { syncFlatAgeCountsFromHousehold } = await import(
      "../residents/household-consistency"
    );
    await syncFlatAgeCountsFromHousehold({
      tenantId: input.tenantId,
      flatId: row.flatId,
      actorUserId: input.actorUserId,
    });
  } else if (row.kind === "household_remove") {
    await removeResidentFromTenant({
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      userId: String(proposed.userId ?? ""),
    });
    if (row.flatId) {
      const { syncFlatAgeCountsFromHousehold } = await import(
        "../residents/household-consistency"
      );
      await syncFlatAgeCountsFromHousehold({
        tenantId: input.tenantId,
        flatId: row.flatId,
        actorUserId: input.actorUserId,
      });
    }
  }

  await db
    .update(profileChangeRequests)
    .set({
      status: "approved",
      pendingKey: null,
      reviewNote: input.note ?? null,
      reviewedBy: input.actorUserId,
      reviewedAt: now,
      updatedBy: input.actorUserId,
    })
    .where(eq(profileChangeRequests.id, row.id));

  await recordAudit({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    action: ActivityType.PROFILE_CHANGE_APPROVED,
    entityType: AuditEntity.PROFILE_CHANGE_REQUEST,
    entityId: row.id,
    message: "Approved resident detail change",
  });

  await notifyUser({
    tenantId: input.tenantId,
    userId: row.userId,
    title: "Details approved",
    body: "Your profile update was approved by the society office.",
  });

  const [updated] = await db
    .select()
    .from(profileChangeRequests)
    .where(eq(profileChangeRequests.id, row.id))
    .limit(1);
  return toDto(updated!);
}

export async function rejectProfileChangeRequest(input: {
  tenantId: string;
  actorUserId: string;
  requestId: string;
  note?: string | null;
}): Promise<ProfileChangeRequestDto> {
  const row = await loadRequest(input.tenantId, input.requestId);
  if (row.status !== "pending") {
    throw new AppError(400, "not_pending", "Only pending requests can be rejected");
  }
  const now = new Date().toISOString().replace("T", " ").replace("Z", "");
  await db
    .update(profileChangeRequests)
    .set({
      status: "rejected",
      pendingKey: null,
      reviewNote: input.note ?? null,
      reviewedBy: input.actorUserId,
      reviewedAt: now,
      updatedBy: input.actorUserId,
    })
    .where(eq(profileChangeRequests.id, row.id));

  await recordAudit({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    action: ActivityType.PROFILE_CHANGE_REJECTED,
    entityType: AuditEntity.PROFILE_CHANGE_REQUEST,
    entityId: row.id,
    message: "Rejected resident detail change",
  });

  await notifyUser({
    tenantId: input.tenantId,
    userId: row.userId,
    title: "Details not approved",
    body: input.note?.trim()
      ? `Your profile update was rejected: ${input.note.trim()}`
      : "Your profile update was rejected by the society office.",
  });

  const [updated] = await db
    .select()
    .from(profileChangeRequests)
    .where(eq(profileChangeRequests.id, row.id))
    .limit(1);
  return toDto(updated!);
}
