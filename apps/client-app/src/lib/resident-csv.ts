import type { ResidentType, ResidentVehicleKind } from "@society-hub/types";
import { vehiclesFromKindCount } from "@society-hub/types";

/** Normalize CSV header keys: lowercase, strip spaces and punctuation. */
export function normalizeCsvHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** Parse a simple CSV (header row required). Supports quoted fields. */
export function parseCsv(text: string): Record<string, string>[] {
  const { headers, rows } = parseCsvTable(text);
  if (!headers.length || !rows.length) return [];
  return rows.map((cells) => {
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = (cells[i] ?? "").trim();
    });
    return row;
  });
}

type CsvTable = {
  headers: string[];
  /** Raw header labels before normalize (positional; duplicates preserved). */
  rawHeaders: string[];
  rows: string[][];
};

function parseCsvTable(text: string): CsvTable {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { headers: [], rawHeaders: [], rows: [] };

  const rawHeaders = splitCsvLine(lines[0]!);
  const headers = rawHeaders.map(normalizeCsvHeader);
  const rows = lines.slice(1).map(splitCsvLine);
  return { headers, rawHeaders, rows };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

const HEADER_ALIASES: Record<string, string> = {
  name: "name",
  residentname: "name",
  phone: "phone",
  mobile: "phone",
  email: "email",
  flat: "flatNumber",
  flatnumber: "flatNumber",
  flatno: "flatNumber",
  wing: "wingName",
  wingname: "wingName",
  floor: "floor",
  parking: "parkingSlot",
  parkingslot: "parkingSlot",
  parkingslotnumber: "parkingSlot",
  isowner: "isOwner",
  owner: "isOwner",
  emergencycontact: "emergencyContact",
  emergency: "emergencyContact",
  vehicle: "vehicleNumber",
  vehiclenumber: "vehicleNumber",
  vehicle_no: "vehicleNumber",
  twowheelers: "twoWheelers",
  twowheeler: "twoWheelers",
  bikes: "twoWheelers",
  twowheelercount: "twoWheelerCount",
  bikecount: "twoWheelerCount",
  noofbikes: "twoWheelerCount",
  fourwheelers: "fourWheelers",
  fourwheeler: "fourWheelers",
  cars: "fourWheelers",
  fourwheelercount: "fourWheelerCount",
  carcount: "fourWheelerCount",
  noofcars: "fourWheelerCount",
  pnggasconnection: "pngGasConnection",
  png: "pngGasConnection",
  pnggas: "pngGasConnection",
  adults: "adultCount",
  adult: "adultCount",
  adultcount: "adultCount",
  noofadults: "adultCount",
  children: "childCount",
  child: "childCount",
  childcount: "childCount",
  kids: "childCount",
  seniorcitizens: "seniorCitizenCount",
  seniorcitizen: "seniorCitizenCount",
  senior: "seniorCitizenCount",
  seniors: "seniorCitizenCount",
  elderly: "seniorCitizenCount",
};

function parseBool(value: string | undefined): boolean | undefined {
  if (value == null || value === "") return undefined;
  const v = value.trim().toLowerCase();
  if (["1", "true", "yes", "y", "owner"].includes(v)) return true;
  if (["0", "false", "no", "n", "tenant"].includes(v)) return false;
  return undefined;
}

export type ResidentCsvRow = {
  name: string;
  phone: string;
  email?: string | null;
  flatNumber: string;
  wingName?: string | null;
  floor?: number | null;
  parkingSlot?: string | null;
  isOwner?: boolean;
  residentType?: ResidentType;
  emergencyContact?: string | null;
  vehicleNumber?: string | null;
  vehicles?: Array<{
    kind: ResidentVehicleKind;
    registrationNumber: string | null;
    parkingPurchased: boolean;
    parkingSlot?: string | null;
  }>;
  pngGasConnection?: boolean;
  adultCount?: number;
  childCount?: number;
  seniorCitizenCount?: number;
};

export type ResidentCsvParseResult = {
  rows: ResidentCsvRow[];
  errors: Array<{ row: number; message: string }>;
};

const KH_DEFAULT_WING = "C";

const KH_FORM_FINGERPRINT = [
  "ownername",
  "ownerscontactnumber1",
  "flatno",
] as const;

/** True when headers look like the Keshav Heights Google Form export. */
export function isKhGoogleFormCsv(headers: string[]): boolean {
  const set = new Set(headers.map(normalizeCsvHeader));
  return KH_FORM_FINGERPRINT.every((h) => set.has(h));
}

/**
 * Auto-detect native SocietyHub CSV vs Keshav Heights Google Form export.
 */
export function mapAnyResidentCsv(text: string): ResidentCsvParseResult {
  const table = parseCsvTable(text);
  if (isKhGoogleFormCsv(table.headers)) {
    return mapKhGoogleFormTable(table);
  }
  return mapResidentCsvRows(parseCsv(text));
}

/** Map Keshav Heights Google Form CSV text into import rows. */
export function mapKhGoogleFormCsv(text: string): ResidentCsvParseResult {
  return mapKhGoogleFormTable(parseCsvTable(text));
}

type FormColIndex = {
  email: number;
  flatNo: number;
  ownerName: number;
  ownerPhone1: number;
  ownerPhone2: number;
  tenantName: number;
  tenantPhone: number;
  fourCount: number;
  fourPlate: number[];
  fourAllotted: number[];
  fourParking: number[];
  twoCount: number;
  twoPlate: number[];
};

function buildKhFormColIndex(headers: string[]): FormColIndex {
  const idx: FormColIndex = {
    email: -1,
    flatNo: -1,
    ownerName: -1,
    ownerPhone1: -1,
    ownerPhone2: -1,
    tenantName: -1,
    tenantPhone: -1,
    fourCount: -1,
    fourPlate: [],
    fourAllotted: [],
    fourParking: [],
    twoCount: -1,
    twoPlate: [],
  };

  headers.forEach((h, i) => {
    const key = normalizeCsvHeader(h);
    // Google Form exports "Email address"; older sheets used "Email".
    if (key === "email" || key === "emailaddress") idx.email = i;
    else if (key === "flatno") idx.flatNo = i;
    else if (key === "ownername") idx.ownerName = i;
    else if (key === "ownerscontactnumber1") idx.ownerPhone1 = i;
    else if (key.startsWith("ownerscontactnumber2")) idx.ownerPhone2 = i;
    else if (
      key.includes("residenttenantname") ||
      key === "ifflatisgivenonrentresidenttenantname"
    ) {
      idx.tenantName = i;
    } else if (
      key === "residentstenantcontactnumber" ||
      key === "residenttenantcontactnumber"
    ) {
      idx.tenantPhone = i;
    } else if (key === "noof4wheelers" || key === "nooffourwheelers") {
      idx.fourCount = i;
    } else if (/^4wheelerregistrationnumber\d*$/.test(key)) {
      idx.fourPlate.push(i);
    } else if (key === "is4wheelerparkingallottedbybuilder") {
      idx.fourAllotted.push(i);
    } else if (/^parkingnumberallottedto4wheeler\d*$/.test(key)) {
      idx.fourParking.push(i);
    } else if (key === "noof2wheelers" || key === "nooftwowheelers") {
      idx.twoCount = i;
    } else if (/^2wheelerregistrationnumber\d*$/.test(key)) {
      idx.twoPlate.push(i);
    }
  });

  return idx;
}

function cell(cells: string[], i: number): string {
  if (i < 0) return "";
  return (cells[i] ?? "").trim();
}

function normalizePhoneDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(-12);
}

/**
 * KH form parking cells are often `A - 203` / `A303`, sometimes with a note
 * (`C 609 want to change…`). Keep a short wing + number label for import.
 */
export function normalizeKhParkingSlot(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dashed = trimmed.match(/^([A-Za-z]+)\s*[-/]\s*(\d[\w-]*)/);
  if (dashed) return `${dashed[1]!.toUpperCase()}-${dashed[2]}`;
  const spaced = trimmed.match(/^([A-Za-z]+)\s+(\d[\w-]*)/);
  if (spaced) return `${spaced[1]!.toUpperCase()}-${spaced[2]}`;
  const glued = trimmed.match(/^([A-Za-z]+)(\d[\w-]*)/);
  if (glued) return `${glued[1]!.toUpperCase()}-${glued[2]}`;
  const bare = trimmed.match(/^(\d[\w-]{0,15})/);
  if (bare) return bare[1]!;
  return trimmed.slice(0, 32);
}

/** Parse Flat No. — bare `1204` defaults wing C; `C-1204` / `C1204` split. */
export function parseKhFlatNo(raw: string): {
  wingName: string;
  flatNumber: string;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const dashed = trimmed.match(/^([A-Za-z]+)\s*[-/]\s*(.+)$/);
  if (dashed) {
    return {
      wingName: dashed[1]!.toUpperCase(),
      flatNumber: dashed[2]!.trim(),
    };
  }

  const glued = trimmed.match(/^([A-Za-z]+)(\d[\w-]*)$/);
  if (glued) {
    return {
      wingName: glued[1]!.toUpperCase(),
      flatNumber: glued[2]!.trim(),
    };
  }

  return { wingName: KH_DEFAULT_WING, flatNumber: trimmed };
}

function mapKhGoogleFormTable(table: CsvTable): ResidentCsvParseResult {
  const rows: ResidentCsvRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];
  if (!table.headers.length) {
    return { rows, errors: [{ row: 1, message: "CSV is empty" }] };
  }

  const col = buildKhFormColIndex(table.rawHeaders);

  table.rows.forEach((cells, idx) => {
    const rowNum = idx + 2;
    const ownerName = cell(cells, col.ownerName);
    const ownerPhone = normalizePhoneDigits(cell(cells, col.ownerPhone1));
    const flatRaw = cell(cells, col.flatNo);
    const flat = parseKhFlatNo(flatRaw);

    if (!ownerName) {
      errors.push({ row: rowNum, message: "Missing owner name" });
      return;
    }
    if (ownerPhone.length < 10) {
      errors.push({ row: rowNum, message: "Owner phone must be at least 10 digits" });
      return;
    }
    if (!flat) {
      errors.push({ row: rowNum, message: "Missing flat number" });
      return;
    }

    const emailRaw = cell(cells, col.email);
    if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      errors.push({ row: rowNum, message: "Invalid email" });
      return;
    }

    const emergency = normalizePhoneDigits(cell(cells, col.ownerPhone2));
    const vehicles = collectKhVehicles(cells, col);
    const parkingSlot =
      vehicles.find((v) => v.kind === "four_wheeler" && v.parkingSlot)?.parkingSlot ??
      null;

    const ownerRow: ResidentCsvRow = {
      name: ownerName,
      phone: ownerPhone,
      email: emailRaw || null,
      flatNumber: flat.flatNumber,
      wingName: flat.wingName,
      parkingSlot,
      isOwner: true,
      residentType: "owner",
    };
    if (emergency.length >= 10) {
      ownerRow.emergencyContact = emergency;
    }
    if (vehicles.length) {
      ownerRow.vehicles = vehicles;
    }
    rows.push(ownerRow);

    const tenantName = cell(cells, col.tenantName);
    const tenantPhone = normalizePhoneDigits(cell(cells, col.tenantPhone));
    if (tenantName && tenantPhone.length >= 10) {
      rows.push({
        name: tenantName,
        phone: tenantPhone,
        flatNumber: flat.flatNumber,
        wingName: flat.wingName,
        isOwner: false,
        residentType: "tenant",
      });
    } else if (tenantName || tenantPhone) {
      errors.push({
        row: rowNum,
        message: "Tenant needs both name and a 10-digit phone (skipped tenant)",
      });
    }
  });

  return { rows, errors };
}

function collectKhVehicles(
  cells: string[],
  col: FormColIndex,
): NonNullable<ResidentCsvRow["vehicles"]> {
  const out: NonNullable<ResidentCsvRow["vehicles"]> = [];

  const plateCount = Math.max(
    col.fourPlate.length,
    col.fourAllotted.length,
    col.fourParking.length,
  );
  for (let i = 0; i < plateCount; i++) {
    const plateRaw = cell(cells, col.fourPlate[i] ?? -1);
    const plate = plateRaw.replace(/\s+/g, "").toUpperCase();
    const allotted = parseBool(cell(cells, col.fourAllotted[i] ?? -1)) === true;
    const slot = normalizeKhParkingSlot(cell(cells, col.fourParking[i] ?? -1));
    if (plate.length >= 4) {
      out.push({
        kind: "four_wheeler",
        registrationNumber: plate,
        parkingPurchased: allotted,
        ...(slot ? { parkingSlot: slot } : {}),
      });
    } else if (slot || allotted) {
      out.push({
        kind: "four_wheeler",
        registrationNumber: null,
        parkingPurchased: allotted,
        ...(slot ? { parkingSlot: slot } : {}),
      });
    }
  }

  for (const i of col.twoPlate) {
    const plate = cell(cells, i).replace(/\s+/g, "").toUpperCase();
    if (plate.length < 4) continue;
    out.push({
      kind: "two_wheeler",
      registrationNumber: plate,
      parkingPurchased: false,
    });
  }

  const hasFourPlate = out.some((v) => v.kind === "four_wheeler");
  const hasTwoPlate = out.some((v) => v.kind === "two_wheeler");
  if (!hasFourPlate) {
    const fourCount = parseCount(cell(cells, col.fourCount));
    if (fourCount != null && fourCount > 0) {
      out.push(...vehiclesFromKindCount("four_wheeler", fourCount));
    }
  }
  if (!hasTwoPlate) {
    const twoCount = parseCount(cell(cells, col.twoCount));
    if (twoCount != null && twoCount > 0) {
      out.push(...vehiclesFromKindCount("two_wheeler", twoCount));
    }
  }

  return out;
}

/** Map raw CSV rows into API import shape with client-side validation. */
export function mapResidentCsvRows(
  raw: Record<string, string>[],
): ResidentCsvParseResult {
  const rows: ResidentCsvRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];

  raw.forEach((rawRow, idx) => {
    const rowNum = idx + 2; // header is line 1
    const mapped: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawRow)) {
      const canon = HEADER_ALIASES[normalizeCsvHeader(key)];
      if (canon) mapped[canon] = value;
    }

    if (!mapped.name) {
      errors.push({ row: rowNum, message: "Missing name" });
      return;
    }
    if (!mapped.phone || mapped.phone.replace(/\D/g, "").length < 10) {
      errors.push({ row: rowNum, message: "Phone must be at least 10 digits" });
      return;
    }
    if (!mapped.flatNumber) {
      errors.push({ row: rowNum, message: "Missing flat number" });
      return;
    }
    if (mapped.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mapped.email)) {
      errors.push({ row: rowNum, message: "Invalid email" });
      return;
    }

    let floor: number | null = null;
    if (mapped.floor) {
      const n = Number(mapped.floor);
      if (!Number.isInteger(n) || n < 0) {
        errors.push({ row: rowNum, message: "Floor must be a non-negative integer" });
        return;
      }
      floor = n;
    }

    const isOwner = parseBool(mapped.isOwner);

    const row: ResidentCsvRow = {
      name: mapped.name,
      phone: mapped.phone.replace(/\D/g, "").slice(-12),
      email: mapped.email || null,
      flatNumber: mapped.flatNumber,
      wingName: mapped.wingName || null,
      floor,
      parkingSlot: mapped.parkingSlot || null,
      isOwner,
    };
    if (mapped.emergencyContact !== undefined && mapped.emergencyContact !== "") {
      row.emergencyContact = mapped.emergencyContact;
    }
    if (mapped.vehicleNumber !== undefined && mapped.vehicleNumber !== "") {
      row.vehicleNumber = mapped.vehicleNumber;
    }
    const pngGasConnection = parseBool(mapped.pngGasConnection);
    if (pngGasConnection !== undefined) {
      row.pngGasConnection = pngGasConnection;
    }
    const adults = parseFamilyCount(mapped.adultCount, "Adult");
    if (adults.error) {
      errors.push({ row: rowNum, message: adults.error });
      return;
    }
    if (adults.value !== undefined) row.adultCount = adults.value;
    const children = parseFamilyCount(mapped.childCount, "Child");
    if (children.error) {
      errors.push({ row: rowNum, message: children.error });
      return;
    }
    if (children.value !== undefined) row.childCount = children.value;
    const seniors = parseFamilyCount(mapped.seniorCitizenCount, "Senior citizen");
    if (seniors.error) {
      errors.push({ row: rowNum, message: seniors.error });
      return;
    }
    if (seniors.value !== undefined) row.seniorCitizenCount = seniors.value;
    const two = parseVehicleField(
      mapped.twoWheelers,
      mapped.twoWheelerCount,
      "two_wheeler",
    );
    if (two.error) {
      errors.push({ row: rowNum, message: two.error });
      return;
    }
    const four = parseVehicleField(
      mapped.fourWheelers,
      mapped.fourWheelerCount,
      "four_wheeler",
    );
    if (four.error) {
      errors.push({ row: rowNum, message: four.error });
      return;
    }
    const vehicles = [...two.vehicles, ...four.vehicles];
    if (vehicles.length === 0 && row.vehicleNumber) {
      vehicles.push({
        kind: "four_wheeler",
        registrationNumber: row.vehicleNumber,
        parkingPurchased: false,
      });
    }
    if (vehicles.length) {
      row.vehicles = vehicles;
    }
    rows.push(row);
  });

  return { rows, errors };
}

function parseFamilyCount(
  raw: string | undefined,
  label: string,
): { value?: number; error?: string } {
  if (!raw?.trim()) return {};
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 0 || n > 50) {
    return { error: `${label} count must be a whole number from 0 to 50` };
  }
  return { value: n };
}

function parseCount(raw: string | undefined): number | null {
  if (!raw?.trim()) return null;
  if (!/^\d+$/.test(raw.trim())) return null;
  return Number(raw.trim());
}

function parseVehicleField(
  listOrCount: string | undefined,
  countOnly: string | undefined,
  kind: ResidentVehicleKind,
): { vehicles: NonNullable<ResidentCsvRow["vehicles"]>; error?: string } {
  const plates = parseVehicleList(listOrCount, kind);
  if (plates.length) return { vehicles: plates };
  const count = parseCount(countOnly) ?? parseCount(listOrCount);
  if (count == null) return { vehicles: [] };
  if (count > 20) {
    return {
      vehicles: [],
      error: `${kind === "two_wheeler" ? "Two-wheeler" : "Four-wheeler"} count cannot exceed 20`,
    };
  }
  return { vehicles: vehiclesFromKindCount(kind, count) };
}

function parseVehicleList(
  raw: string | undefined,
  kind: ResidentVehicleKind,
): NonNullable<ResidentCsvRow["vehicles"]> {
  if (!raw?.trim() || parseCount(raw) != null) return [];
  const out: NonNullable<ResidentCsvRow["vehicles"]> = [];
  for (const part of raw.split(";")) {
    const [plateRaw, flagRaw] = part.split("|").map((s) => s.trim());
    const plate = (plateRaw ?? "").replace(/\s+/g, "").toUpperCase();
    if (plate.length < 4) continue;
    const flag = (flagRaw ?? "").toLowerCase();
    out.push({
      kind,
      registrationNumber: plate,
      parkingPurchased: ["purchased", "yes", "true", "extra", "1"].includes(flag),
    });
  }
  return out;
}
