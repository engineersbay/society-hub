import { and, eq } from "drizzle-orm";
import type { SocietyResidentDto } from "@society-hub/types";
import { db } from "../../db/client";
import { residents } from "../../db/schema";
import { AppError } from "../../lib/errors";
import type { AccessClaims } from "@society-hub/auth";
import { listResidentsForTenant } from "../admin/list-residents";
import { linkedFlatIdOrThrow } from "./household-helpers";

export async function requireLinkedFlat(claims: AccessClaims) {
  return linkedFlatIdOrThrow(claims.flatId);
}

export async function requireFlatOwner(claims: AccessClaims) {
  const flatId = await requireLinkedFlat(claims);
  const [link] = await db
    .select({ isOwner: residents.isOwner })
    .from(residents)
    .where(
      and(
        eq(residents.tenantId, claims.tenantId),
        eq(residents.userId, claims.sub),
        eq(residents.flatId, flatId),
        eq(residents.isDeleted, false),
      ),
    )
    .limit(1);
  if (!link?.isOwner) {
    throw new AppError(
      403,
      "forbidden",
      "Only the flat owner can add family members",
    );
  }
  return flatId;
}

export function listHouseholdMembers(
  tenantId: string,
  flatId: string,
): Promise<SocietyResidentDto[]> {
  return listResidentsForTenant(tenantId, flatId);
}
