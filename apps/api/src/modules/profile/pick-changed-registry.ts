import type { z } from "zod";
import type { updateResidentProfileSchema } from "@society-hub/validation";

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
  "maintenancePaise",
];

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
