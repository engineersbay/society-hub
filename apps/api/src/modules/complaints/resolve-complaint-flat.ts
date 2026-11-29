import type { Role } from "@society-hub/types";
import { AppError } from "../../lib/errors";
import { isStaffRole } from "../../lib/auth-helpers";

/**
 * FR-CMP-1: residents raise against a flat they currently occupy.
 * Multi-flat owners may pass any of their active `flatId`s; otherwise the
 * linked (primary) household flat is used. Staff may pass any tenant flat.
 */
export function resolveComplaintFlatId(input: {
  role: Role;
  linkedFlatId: string | null | undefined;
  requestedFlatId: string | null | undefined;
  /** Live occupancy flats for the actor; defaults to linkedFlatId when omitted. */
  activeFlatIds?: string[] | null;
}): string {
  const linked = input.linkedFlatId || null;
  const requested = input.requestedFlatId || null;
  const active =
    input.activeFlatIds && input.activeFlatIds.length > 0
      ? input.activeFlatIds
      : linked
        ? [linked]
        : [];

  if (!isStaffRole(input.role)) {
    if (active.length === 0) {
      throw new AppError(
        400,
        "no_flat",
        "User is not linked to a flat; cannot raise complaint",
      );
    }
    if (requested) {
      if (!active.includes(requested)) {
        throw new AppError(
          403,
          "forbidden",
          "Cannot raise complaint for another flat",
        );
      }
      return requested;
    }
    return linked && active.includes(linked) ? linked : active[0]!;
  }

  const flatId = requested ?? linked;
  if (!flatId) {
    throw new AppError(400, "no_flat", "Select a flat to raise this complaint");
  }
  return flatId;
}
