import type { ParkingKind, ParkingSlotDto } from "@society-hub/types";

export type ParkingRow = Pick<
  ParkingSlotDto,
  "id" | "kind" | "wing" | "slotNumber" | "flatId" | "flatNumber"
>;

export function parkingKindOf(slot: Pick<ParkingRow, "kind">): ParkingKind {
  return slot.kind === "puzzle" ? "puzzle" : "open";
}

export function parkingKindLabel(kind: ParkingKind): string {
  return kind === "puzzle" ? "Puzzle" : "Open";
}

export function parkingSlotLabel(
  slot: Pick<ParkingRow, "kind" | "wing" | "slotNumber">,
): string {
  // Prefix "Lot" so puzzle labels (C · 304) are not mistaken for flat numbers (C-1302).
  return parkingKindOf(slot) === "puzzle"
    ? `Lot ${slot.wing?.trim() || "—"} · ${slot.slotNumber}`
    : `Lot ${slot.slotNumber}`;
}

/** Parse stored labels like `C-304`, `C · 304`, `A 101`, or bare `304`. */
export function parseStoredParkingLabel(raw: string | null | undefined): {
  wing: string | null;
  slotNumber: string;
} | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const dashed = trimmed.match(/^([A-Za-z]+)\s*[-/·.]\s*(.+)$/);
  if (dashed) {
    return {
      wing: dashed[1]!.toUpperCase(),
      slotNumber: dashed[2]!.trim(),
    };
  }
  const spaced = trimmed.match(/^([A-Za-z]+)\s+(\S.+)$/);
  if (spaced) {
    return {
      wing: spaced[1]!.toUpperCase(),
      slotNumber: spaced[2]!.trim(),
    };
  }
  return { wing: null, slotNumber: trimmed };
}

/** Resolve a parking row from flat assignment, label (`C-304`), or slot id. */
export function matchParkingRow<T extends ParkingRow>(
  slots: T[],
  opts: {
    flatId?: string | null;
    parkingSlot?: string | null;
    parkingSlotId?: string | null;
  },
): T | undefined {
  const byId = opts.parkingSlotId?.trim();
  if (byId) {
    const hit = slots.find((p) => p.id === byId);
    if (hit) return hit;
  }
  const flatId = opts.flatId?.trim();
  if (flatId) {
    const hit = slots.find((p) => p.flatId === flatId);
    if (hit) return hit;
  }
  const parsed = parseStoredParkingLabel(opts.parkingSlot);
  if (!parsed) return undefined;
  const number = parsed.slotNumber.toLowerCase();
  if (parsed.wing) {
    const wing = parsed.wing.toUpperCase();
    return slots.find(
      (p) =>
        p.slotNumber.trim().toLowerCase() === number &&
        (p.wing ?? "").trim().toUpperCase() === wing,
    );
  }
  return (
    slots.find((p) => p.slotNumber.trim().toLowerCase() === number) ??
    slots.find(
      (p) =>
        canonicalSlotKey(p) === opts.parkingSlot?.trim().toUpperCase(),
    )
  );
}

function canonicalSlotKey(slot: ParkingRow): string {
  if (parkingKindOf(slot) === "puzzle" && slot.wing?.trim()) {
    return `${slot.wing.trim().toUpperCase()}-${slot.slotNumber.trim()}`;
  }
  return slot.slotNumber.trim().toUpperCase();
}

/** Display helper for denormalized `flats.parking_slot` strings (`C-304`, `304`, `A 101`). */
export function formatStoredParkingLabel(raw: string | null | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) return "—";
  const dashed = trimmed.match(/^([A-Za-z]+)\s*[-/]\s*(.+)$/);
  if (dashed) {
    return parkingSlotLabel({
      kind: "puzzle",
      wing: dashed[1]!.toUpperCase(),
      slotNumber: dashed[2]!.trim(),
    });
  }
  const spaced = trimmed.match(/^([A-Za-z]+)\s+(\S.+)$/);
  if (spaced) {
    return parkingSlotLabel({
      kind: "puzzle",
      wing: spaced[1]!.toUpperCase(),
      slotNumber: spaced[2]!.trim(),
    });
  }
  return parkingSlotLabel({ kind: "open", wing: null, slotNumber: trimmed });
}

export function isParkingAssignable(
  slot: Pick<ParkingRow, "id" | "flatId">,
  flatId: string,
  currentSlotId: string,
): boolean {
  return !slot.flatId || slot.flatId === flatId || slot.id === currentSlotId;
}

export function parkingSlotsOfKind(
  slots: ParkingRow[],
  kind: ParkingKind,
): ParkingRow[] {
  return slots.filter((slot) => parkingKindOf(slot) === kind);
}

/** Wing A→D, then slot number numerically (A · 101 before A · 1001). */
export function compareParkingSlots(a: ParkingRow, b: ParkingRow): number {
  const wingA = (a.wing ?? "").trim();
  const wingB = (b.wing ?? "").trim();
  const wingCmp = wingA.localeCompare(wingB, undefined, {
    numeric: true,
    sensitivity: "base",
  });
  if (wingCmp !== 0) return wingCmp;
  return a.slotNumber.localeCompare(b.slotNumber, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function assignableParkingSlots(
  slots: ParkingRow[],
  kind: ParkingKind,
  flatId: string,
  currentSlotId: string,
  opts?: { wing?: string | null },
): ParkingRow[] {
  const wing = opts?.wing?.trim().toUpperCase() || null;
  return parkingSlotsOfKind(slots, kind)
    .filter((slot) => isParkingAssignable(slot, flatId, currentSlotId))
    .filter((slot) => {
      if (!wing || kind !== "puzzle") return true;
      // Keep lots already on this flat even if wing label differs.
      if (slot.flatId === flatId || slot.id === currentSlotId) return true;
      return (slot.wing ?? "").trim().toUpperCase() === wing;
    })
    .sort(compareParkingSlots);
}

export function otherAssignedParkingSlots(
  slots: ParkingRow[],
  kind: ParkingKind,
  flatId: string,
  currentSlotId: string,
): ParkingRow[] {
  return parkingSlotsOfKind(slots, kind)
    .filter((slot) => !isParkingAssignable(slot, flatId, currentSlotId))
    .sort(compareParkingSlots);
}

export function preferredParkingKind(
  slots: ParkingRow[],
  assigned: ParkingRow | undefined,
  flatId: string,
  currentSlotId: string,
): ParkingKind {
  if (assigned) return parkingKindOf(assigned);
  if (assignableParkingSlots(slots, "puzzle", flatId, currentSlotId).length) {
    return "puzzle";
  }
  if (assignableParkingSlots(slots, "open", flatId, currentSlotId).length) {
    return "open";
  }
  return "puzzle";
}

export function parkingNumberHint(
  slots: ParkingRow[],
  kind: ParkingKind,
  flatId: string,
  currentSlotId: string,
  opts?: { wing?: string | null },
): string | null {
  if (slots.length === 0) {
    return "Add parking lots in Manage first, then pick a number here.";
  }
  const assignable = assignableParkingSlots(
    slots,
    kind,
    flatId,
    currentSlotId,
    opts,
  );
  if (assignable.length > 0) return null;

  const otherKind: ParkingKind = kind === "puzzle" ? "open" : "puzzle";
  const otherFree = assignableParkingSlots(
    slots,
    otherKind,
    flatId,
    currentSlotId,
    opts,
  ).length;
  const takenHere = otherAssignedParkingSlots(
    slots,
    kind,
    flatId,
    currentSlotId,
  ).length;
  const kindLabel = parkingKindLabel(kind);
  const otherLabel = parkingKindLabel(otherKind);

  if (takenHere > 0 && otherFree > 0) {
    return `All ${kindLabel} lots are assigned to other flats. Switch to ${otherLabel} to see free lots, or clear a lot in Manage.`;
  }
  if (takenHere > 0) {
    return `All ${kindLabel} lots are assigned to other flats. Clear a lot in Manage to assign it here.`;
  }
  if (otherFree > 0) {
    return `No ${kindLabel} lots yet. Switch Parking type to ${otherLabel} to see the lots added in Manage.`;
  }
  if (parkingSlotsOfKind(slots, otherKind).length > 0) {
    return `No free ${kindLabel} lots. Switch Parking type to see ${otherLabel} lots.`;
  }
  return "No parking lots match this type. Add them in Manage.";
}
