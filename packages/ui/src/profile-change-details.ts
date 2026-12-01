import type { ProfileChangeRequestDto, ProfileChangeRequestKind } from "@society-hub/types";

export type ProfileChangeDetailRow = {
  key: string;
  label: string;
  current: string | null;
  proposed: string;
};

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  dateOfBirth: "Date of birth",
  emergencyContact: "Emergency contact",
  emergencyContactName: "Emergency contact name",
  emergencyContactRelation: "Emergency contact relation",
  emergencyContactPhone: "Emergency contact phone",
  vehicleNumber: "Vehicle number",
  vehicles: "Vehicles",
  pngGasConnection: "PNG gas",
  adultCount: "Adults",
  childCount: "Children",
  seniorCitizenCount: "Senior citizens",
  parkingSlot: "Parking slot",
  parkingSlotId: "Parking lot",
  maintenancePaise: "Monthly maintenance ₹",
  phone: "Mobile",
  email: "Email",
  userId: "Member",
};

/** Keys that are internal / redundant when a friendlier field is also present. */
const HIDDEN_WHEN = {
  parkingSlotId: "parkingSlot",
} as const;

function formatScalar(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function formatVehicles(value: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return "None";
  return value
    .map((row) => {
      if (!row || typeof row !== "object") return String(row);
      const v = row as Record<string, unknown>;
      const plate = String(v.registrationNumber ?? "").trim() || "—";
      const kind = v.kind === "two_wheeler" ? "2W" : v.kind === "four_wheeler" ? "4W" : "";
      const slot = v.parkingSlot ? ` @ ${String(v.parkingSlot)}` : "";
      const extra = v.parkingPurchased ? " (extra)" : "";
      return `${kind ? `${kind} ` : ""}${plate}${slot}${extra}`.trim();
    })
    .join("; ");
}

export function formatProposedValue(key: string, value: unknown): string {
  if (key === "vehicles") return formatVehicles(value);
  if (key === "pngGasConnection") return formatScalar(value);
  if (key === "maintenancePaise") {
    if (value === null || value === undefined || value === "") return "—";
    const paise = Number(value);
    if (!Number.isFinite(paise)) return formatScalar(value);
    return `₹${(paise / 100).toFixed(0)}`;
  }
  return formatScalar(value);
}

/** Stable vehicle signature so list order alone is not treated as a change. */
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

/** True when staff should treat current and proposed as the same value. */
export function profileFieldUnchanged(
  key: string,
  current: unknown,
  proposed: unknown,
): boolean {
  if (key === "vehicles") {
    const a = vehicleSignatures(current);
    const b = vehicleSignatures(proposed);
    return a.length === b.length && a.every((sig, i) => sig === b[i]);
  }
  return formatProposedValue(key, current) === formatProposedValue(key, proposed);
}

export function kindLabel(kind: ProfileChangeRequestKind): string {
  switch (kind) {
    case "profile":
      return "Profile / household details";
    case "household_add":
      return "Add family member";
    case "household_update":
      return "Update family member";
    case "household_remove":
      return "Remove family member";
    default:
      return kind;
  }
}

/**
 * Turn a change request into readable rows for staff review before approve/reject.
 */
export function profileChangeDetailRows(
  req: Pick<ProfileChangeRequestDto, "kind" | "proposed" | "current">,
): ProfileChangeDetailRow[] {
  const proposed = req.proposed ?? {};
  const current = req.current ?? null;
  const keys = Object.keys(proposed).filter((key) => {
    const hideWhen = HIDDEN_WHEN[key as keyof typeof HIDDEN_WHEN];
    if (hideWhen && proposed[hideWhen] !== undefined) return false;
    return proposed[key] !== undefined;
  });

  if (req.kind === "household_add") {
    return [
      {
        key: "name",
        label: "Name",
        current: null,
        proposed: formatProposedValue("name", proposed.name),
      },
      {
        key: "phone",
        label: "Mobile",
        current: null,
        proposed: formatProposedValue("phone", proposed.phone),
      },
      {
        key: "email",
        label: "Email",
        current: null,
        proposed: formatProposedValue("email", proposed.email),
      },
      {
        key: "dateOfBirth",
        label: "Date of birth",
        current: null,
        proposed: formatProposedValue("dateOfBirth", proposed.dateOfBirth),
      },
    ].filter((row) => row.proposed !== "—" || row.key === "name");
  }

  if (req.kind === "household_remove") {
    return [
      {
        key: "userId",
        label: "Member to remove",
        current:
          current && current.name !== undefined
            ? formatProposedValue("name", current.name)
            : null,
        proposed: formatProposedValue(
          "name",
          proposed.name ?? current?.name ?? proposed.userId,
        ),
      },
    ];
  }

  if (req.kind === "household_update") {
    const householdKeys = ["name", "phone", "email", "dateOfBirth"] as const;
    return householdKeys
      .filter((key) => proposed[key] !== undefined)
      .map((key) => ({
        key,
        label: FIELD_LABELS[key] ?? key,
        current:
          current && current[key] !== undefined
            ? formatProposedValue(key, current[key])
            : null,
        proposed: formatProposedValue(key, proposed[key]),
      }))
      .filter(
        (row) =>
          row.current === null ||
          !profileFieldUnchanged(row.key, current?.[row.key], proposed[row.key]),
      );
  }

  return keys
    .map((key) => ({
      key,
      label: FIELD_LABELS[key] ?? key,
      current:
        current && current[key] !== undefined
          ? formatProposedValue(key, current[key])
          : null,
      proposed: formatProposedValue(key, proposed[key]),
    }))
    .filter(
      (row) =>
        row.current === null ||
        !profileFieldUnchanged(row.key, current?.[row.key], proposed[row.key]),
    );
}
