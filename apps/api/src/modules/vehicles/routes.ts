import { Elysia } from "elysia";
import { vehicleCheckQuerySchema } from "@society-hub/validation";
import { ActivityType, recordAudit } from "../../lib/audit";
import { authPlugin, requireAuth } from "../../lib/auth-context";
import { AppError } from "../../lib/errors";
import { checkVehicleRegistration, plateLast4 } from "./service";

export const vehicleRoutes = new Elysia({ prefix: "/v1/vehicles" })
  .use(authPlugin)
  .get("/check", async ({ auth, query }) => {
    const claims = requireAuth(auth);
    const parsed = vehicleCheckQuerySchema.parse(query);
    const plate = plateLast4(parsed.q);
    if (plate.length < 4) {
      throw new AppError(
        400,
        "invalid_plate",
        "Enter at least 4 letters or digits from the vehicle number",
      );
    }
    const result = await checkVehicleRegistration({
      tenantId: claims.tenantId,
      role: claims.role,
      query: parsed.q,
    });
    await recordAudit({
      tenantId: claims.tenantId,
      actorUserId: claims.sub,
      action: ActivityType.VEHICLE_LOOKUP,
      entityType: "resident_vehicle",
      entityId: claims.tenantId,
      message: `Vehicle check ${plate} ${result.entry}`,
      meta: { plateLast4: plate, entry: result.entry, matchCount: result.matches.length },
    });
    return result;
  });
