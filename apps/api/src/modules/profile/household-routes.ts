import { Elysia } from "elysia";
import { and, eq } from "drizzle-orm";
import { addHouseholdMemberSchema } from "@society-hub/validation";
import { authPlugin, requireAuth } from "../../lib/auth-context";
import { AppError } from "../../lib/errors";
import { db } from "../../db/client";
import { residents } from "../../db/schema";
import {
  listHouseholdMembers,
  requireFlatOwner,
  requireLinkedFlat,
} from "./household-service";
import { submitHouseholdChangeRequest } from "./change-requests";

async function assertHouseholdMemberOnFlat(
  tenantId: string,
  flatId: string,
  userId: string,
) {
  const [row] = await db
    .select({ id: residents.id })
    .from(residents)
    .where(
      and(
        eq(residents.tenantId, tenantId),
        eq(residents.flatId, flatId),
        eq(residents.userId, userId),
        eq(residents.isDeleted, false),
      ),
    )
    .limit(1);
  if (!row) {
    throw new AppError(404, "not_found", "Household member not found");
  }
}

export const householdRoutes = new Elysia({ prefix: "/v1/household" })
  .use(authPlugin)
  .get("/members", async ({ auth }) => {
    const claims = requireAuth(auth);
    const flatId = await requireLinkedFlat(claims);
    return listHouseholdMembers(claims.tenantId, flatId);
  })
  .post("/members", async ({ auth, body }) => {
    const claims = requireAuth(auth);
    await requireFlatOwner(claims);
    const parsed = addHouseholdMemberSchema.parse(body);
    const pending = await submitHouseholdChangeRequest({
      tenantId: claims.tenantId,
      userId: claims.sub,
      kind: "household_add",
      proposed: {
        name: parsed.name,
        phone: parsed.phone ?? null,
        email: parsed.email ?? null,
        dateOfBirth: parsed.dateOfBirth ?? null,
      },
    });
    return { pendingChangeRequest: pending };
  })
  .patch("/members/:userId", async ({ auth, params, body }) => {
    const claims = requireAuth(auth);
    const flatId = await requireFlatOwner(claims);
    const parsed = addHouseholdMemberSchema.parse(body);
    if (params.userId === claims.sub) {
      throw new AppError(
        409,
        "cannot_edit_owner",
        "Change the owner from Onboard, not from family members.",
      );
    }
    await assertHouseholdMemberOnFlat(claims.tenantId, flatId, params.userId);
    const pending = await submitHouseholdChangeRequest({
      tenantId: claims.tenantId,
      userId: claims.sub,
      kind: "household_update",
      proposed: {
        userId: params.userId,
        name: parsed.name,
        phone: parsed.phone ?? null,
        email: parsed.email ?? null,
        dateOfBirth: parsed.dateOfBirth ?? null,
      },
    });
    return { pendingChangeRequest: pending };
  })
  .delete("/members/:userId", async ({ auth, params }) => {
    const claims = requireAuth(auth);
    const flatId = await requireFlatOwner(claims);
    if (params.userId === claims.sub) {
      throw new AppError(
        409,
        "cannot_remove_owner",
        "The owner cannot be removed here.",
      );
    }
    await assertHouseholdMemberOnFlat(claims.tenantId, flatId, params.userId);
    const pending = await submitHouseholdChangeRequest({
      tenantId: claims.tenantId,
      userId: claims.sub,
      kind: "household_remove",
      proposed: { userId: params.userId },
    });
    return { pendingChangeRequest: pending };
  });
