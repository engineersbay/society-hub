import type { Role } from "@society-hub/types";
import { canUseAdminMode } from "../app-mode";

export function canSeeVehicleOwner(role: Role | null | undefined) {
  return canUseAdminMode(role) || role === "security";
}

export function isSecurityRole(role: Role | null | undefined) {
  return role === "security";
}
