import { Elysia } from "elysia";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { ResidentProfileDto } from "@society-hub/types";
import {
  updateResidentProfileSchema,
  uploadDocumentMetaSchema,
} from "@society-hub/validation";
import { db } from "../../db/client";
import {
  buildings,
  flats,
  residentProfiles,
  residents,
  societies,
  users,
  wings,
} from "../../db/schema";
import { AppError } from "../../lib/errors";
import { authPlugin, requireAuth } from "../../lib/auth-context";
import {
  listDocuments,
  listFamilyMembers,
  listVehiclesForFlat,
  parseCommunicationPreferences,
} from "../residents/repository";
import {
  getDocumentRow,
  readDocumentFile,
  storeDocument,
} from "../residents/documents";
import {
  healFlatAgeCountsIfEmpty,
  listFamilyMembersForFlat,
  resolveParkingSlotForFlat,
  syncFlatParkingLabelFromInventory,
} from "../residents/household-consistency";
import { upsertProfile } from "./upsert-profile";
import { applyResidentProfilePatch, vehicleCountsForFlat } from "./apply-patch";
import { listResidentVehicles } from "../admin/onboard-resident";
import {
  findPendingChangeRequest,
  hasRegistryFields,
  splitProfilePatch,
  submitProfileChangeRequest,
} from "./change-requests";

/** Resident self-service: prefs apply now; registry fields queue for staff approval. */
export async function handleResidentProfilePatch(
  tenantId: string,
  userId: string,
  parsed: ReturnType<typeof updateResidentProfileSchema.parse>,
) {
  const { immediate, registry } = splitProfilePatch(parsed);

  if (immediate.communicationPreferences !== undefined) {
    await upsertProfile(tenantId, userId, {
      communicationPreferences: immediate.communicationPreferences,
    });
  }

  if (hasRegistryFields(registry)) {
    await submitProfileChangeRequest({
      tenantId,
      userId,
      registry,
    });
  }

  return getProfileDto(tenantId, userId);
}

/** Shared with auth/routes.ts so `PATCH /v1/auth/profile` (used by the SDK) stays in sync. */
export { upsertProfile, applyResidentProfilePatch };

/** The signed-in user's live membership in the current society, if any. */
async function findOwnMembership(tenantId: string, userId: string) {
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

export async function getProfileDto(
  tenantId: string,
  userId: string,
): Promise<ResidentProfileDto> {
  const [[profile], [society], [user], membership] = await Promise.all([
    db
      .select()
      .from(residentProfiles)
      .where(
        and(
          eq(residentProfiles.tenantId, tenantId),
          eq(residentProfiles.userId, userId),
          eq(residentProfiles.isDeleted, false),
        ),
      )
      .limit(1),
    db
      .select({ name: societies.name })
      .from(societies)
      .where(and(eq(societies.id, tenantId), eq(societies.isDeleted, false)))
      .limit(1),
    db.select().from(users).where(eq(users.id, userId)).limit(1),
    findOwnMembership(tenantId, userId),
  ]);

  const [flatRow] = membership
    ? await db
        .select({
          id: flats.id,
          number: flats.number,
          floor: flats.floor,
          parkingSlot: flats.parkingSlot,
          pngGasConnection: flats.pngGasConnection,
          adultCount: flats.adultCount,
          childCount: flats.childCount,
          seniorCitizenCount: flats.seniorCitizenCount,
          maintenancePaise: flats.maintenancePaise,
          maintenancePaidThroughYm: flats.maintenancePaidThroughYm,
          wingName: wings.name,
          buildingName: buildings.name,
        })
        .from(flats)
        .leftJoin(wings, eq(wings.id, flats.wingId))
        .leftJoin(buildings, eq(buildings.id, wings.buildingId))
        .where(and(eq(flats.id, membership.flatId), eq(flats.isDeleted, false)))
        .limit(1)
    : [];

  const [family, documents, vehicles] = await Promise.all([
    membership?.flatId
      ? listFamilyMembersForFlat(tenantId, membership.flatId)
      : membership
        ? listFamilyMembers(tenantId, membership.id)
        : Promise.resolve([]),
    membership ? listDocuments(tenantId, membership.id) : Promise.resolve([]),
    membership?.flatId
      ? listVehiclesForFlat(tenantId, membership.flatId)
      : listResidentVehicles(tenantId, userId),
  ]);
  const vehicleCounts = flatRow
    ? await vehicleCountsForFlat(tenantId, flatRow.id)
    : { twoWheelerCount: 0, fourWheelerCount: 0 };

  const pendingChangeRequest = await findPendingChangeRequest(tenantId, userId);

  let adultCount = flatRow ? Number(flatRow.adultCount ?? 0) : 0;
  let childCount = flatRow ? Number(flatRow.childCount ?? 0) : 0;
  let seniorCitizenCount = flatRow
    ? Number(flatRow.seniorCitizenCount ?? 0)
    : 0;
  let parkingSlot = flatRow?.parkingSlot ?? null;
  if (flatRow) {
    const healed = await healFlatAgeCountsIfEmpty({
      tenantId,
      flatId: flatRow.id,
      actorUserId: userId,
      stored: { adultCount, childCount, seniorCitizenCount },
    });
    adultCount = healed.adultCount;
    childCount = healed.childCount;
    seniorCitizenCount = healed.seniorCitizenCount;
    parkingSlot =
      (await syncFlatParkingLabelFromInventory({
        tenantId,
        flatId: flatRow.id,
        actorUserId: userId,
      })) ??
      (await resolveParkingSlotForFlat(
        tenantId,
        flatRow.id,
        flatRow.parkingSlot,
      ));
  }

  return {
    userId,
    name: user?.name ?? null,
    phone: user?.phone ?? null,
    email: user?.email ?? null,
    dateOfBirth: user?.dateOfBirth ?? null,
    emergencyContact: profile?.emergencyContact ?? null,
    emergencyContactName: profile?.emergencyContactName ?? null,
    emergencyContactRelation: profile?.emergencyContactRelation ?? null,
    emergencyContactPhone: profile?.emergencyContactPhone ?? null,
    vehicleNumber: profile?.vehicleNumber ?? null,
    communicationPreferences: parseCommunicationPreferences(
      profile?.communicationPrefsJson,
    ),
    vehicles,
    societyName: society?.name ?? null,
    membership: membership
      ? {
          id: membership.id,
          residentType: membership.residentType,
          isPrimary: Boolean(membership.isPrimary),
          status: membership.status,
          verificationStatus: membership.verificationStatus,
          rejectionReason: membership.rejectionReason,
          moveInDate: membership.moveInDate,
          moveOutDate: membership.moveOutDate,
        }
      : null,
    family,
    documents: documents.map((d) => ({
      ...d,
      downloadPath: `/v1/profile/documents/${d.id}/file`,
    })),
    flat: flatRow
      ? {
          id: flatRow.id,
          number: flatRow.number,
          wingName: flatRow.wingName ?? null,
          buildingName: flatRow.buildingName ?? null,
          floor: flatRow.floor ?? null,
          parkingSlot,
          pngGasConnection: Boolean(flatRow.pngGasConnection),
          adultCount,
          childCount,
          seniorCitizenCount,
          twoWheelerCount: vehicleCounts.twoWheelerCount,
          fourWheelerCount: vehicleCounts.fourWheelerCount,
          maintenancePaise: flatRow.maintenancePaise ?? null,
          maintenancePaidThroughYm: flatRow.maintenancePaidThroughYm ?? null,
          isOwner: membership?.residentType === "owner",
        }
      : null,
    pendingChangeRequest,
  };
}

export const profileRoutes = new Elysia({ prefix: "/v1/profile" })
  .use(authPlugin)
  .get("/", async ({ auth }) => {
    const claims = requireAuth(auth);
    return getProfileDto(claims.tenantId, claims.sub);
  })
  .patch("/", async ({ auth, body }) => {
    const claims = requireAuth(auth);
    const parsed = updateResidentProfileSchema.parse(body);
    return handleResidentProfilePatch(claims.tenantId, claims.sub, parsed);
  })
  /** Residents upload their own verification documents; admins review them. */
  .post("/documents", async ({ auth, request }) => {
    const claims = requireAuth(auth);
    const membership = await findOwnMembership(claims.tenantId, claims.sub);
    if (!membership) {
      throw new AppError(
        404,
        "no_membership",
        "You are not linked to a flat in this society yet",
      );
    }
    const form = await request.formData();
    const meta = uploadDocumentMetaSchema.parse({
      docType: form.get("docType") ?? undefined,
      documentNumber: form.get("documentNumber") ?? undefined,
      expiresAt: form.get("expiresAt") ?? undefined,
    });
    const dto = await storeDocument({
      tenantId: claims.tenantId,
      actorUserId: claims.sub,
      residentId: membership.id,
      file: form.get("file"),
      meta,
    });
    return { ...dto, downloadPath: `/v1/profile/documents/${dto.id}/file` };
  })
  /** A resident may re-read only their own documents. */
  .get("/documents/:id/file", async ({ auth, params }) => {
    const claims = requireAuth(auth);
    const doc = await getDocumentRow(claims.tenantId, params.id);
    const owner = await db
      .select({ userId: residents.userId })
      .from(residents)
      .where(
        and(
          eq(residents.id, doc.residentId),
          eq(residents.tenantId, claims.tenantId),
        ),
      )
      .limit(1);
    if (owner[0]?.userId !== claims.sub) {
      throw new AppError(403, "forbidden", "Not your document");
    }
    return readDocumentFile({
      tenantId: claims.tenantId,
      actorUserId: claims.sub,
      documentId: params.id,
    });
  });
