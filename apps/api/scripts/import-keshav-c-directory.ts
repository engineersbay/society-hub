/**
 * One-off: apply Keshav Heights C wing directory from Excel onto production DB.
 *
 * - Renames pilot society to "Keshav Heights"
 * - Ensures every Excel flat sits on wing C (moves 101 off A if needed)
 * - Writes directory owner names into flats.details_json (no fake phones)
 *
 * Usage (from apps/api):
 *   DATABASE_URL=... bun run scripts/import-keshav-c-directory.ts \
 *     --xlsx ../../TestData/Keshav\ Height\ C/SocietyHub_Flat_Owners.xlsx
 */
import { and, eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { buildings, flats, societies, wings } from "../src/db/schema";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";

type ExcelRow = {
  floor: number;
  flatNumber: string;
  owners: string | null;
};

function floorFromLabel(raw: unknown): number {
  const s = String(raw ?? "").trim().toLowerCase();
  const m = s.match(/(\d+)/);
  if (m) return Number(m[1]);
  if (typeof raw === "number") return raw;
  throw new Error(`Cannot parse floor: ${raw}`);
}

async function readExcel(path: string): Promise<ExcelRow[]> {
  // Prefer Python openpyxl via subprocess — Bun has no openpyxl.
  const proc = Bun.spawn(
    [
      "/tmp/sh-xlsx-venv/bin/python",
      "-c",
      `
from openpyxl import load_workbook
import json, sys
wb = load_workbook(sys.argv[1], data_only=True)
ws = wb["Flat Owners"]
rows = list(ws.iter_rows(values_only=True))
headers = [str(h).strip() if h is not None else "" for h in rows[0]]
out = []
for r in rows[1:]:
    if all(c is None or str(c).strip()=="" for c in r):
        continue
    d = dict(zip(headers, r))
    flat = d.get("Flat Number")
    floor = d.get("Floor")
    owners = d.get("Owner Name(s) as displayed")
    out.append({
        "floor": floor,
        "flatNumber": str(int(flat)) if isinstance(flat, (int, float)) else str(flat).strip(),
        "owners": None if owners is None or str(owners).strip()=="" else str(owners).strip(),
    })
print(json.dumps(out))
`,
      path,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`Excel parse failed: ${stderr || stdout}`);
  }
  const raw = JSON.parse(stdout) as Array<{
    floor: unknown;
    flatNumber: string;
    owners: string | null;
  }>;
  return raw.map((r) => ({
    floor: floorFromLabel(r.floor),
    flatNumber: r.flatNumber,
    owners: r.owners,
  }));
}

function parseDetails(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const out: Record<string, string> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (typeof val === "string") out[k] = val;
      }
      return out;
    }
  } catch {
    /* ignore */
  }
  return {};
}

async function main() {
  const args = process.argv.slice(2);
  const xIdx = args.indexOf("--xlsx");
  const xlsx =
    xIdx >= 0
      ? args[xIdx + 1]
      : "../../TestData/Keshav Height C/SocietyHub_Flat_Owners.xlsx";
  if (!xlsx) throw new Error("--xlsx path required");

  const rows = await readExcel(xlsx);
  console.log(`Excel rows: ${rows.length}`);

  const [society] = await db
    .select()
    .from(societies)
    .where(and(eq(societies.id, TENANT_ID), eq(societies.isDeleted, false)))
    .limit(1);
  if (!society) throw new Error(`Society ${TENANT_ID} not found`);

  if (society.name !== "Keshav Heights") {
    await db
      .update(societies)
      .set({ name: "Keshav Heights", updatedBy: society.updatedBy })
      .where(eq(societies.id, TENANT_ID));
    console.log(`Renamed society "${society.name}" → "Keshav Heights"`);
  } else {
    console.log("Society already named Keshav Heights");
  }

  let [wingC] = await db
    .select()
    .from(wings)
    .where(
      and(
        eq(wings.tenantId, TENANT_ID),
        eq(wings.name, "C"),
        eq(wings.isDeleted, false),
      ),
    )
    .limit(1);

  if (!wingC) {
    const [building] = await db
      .select()
      .from(buildings)
      .where(
        and(eq(buildings.tenantId, TENANT_ID), eq(buildings.isDeleted, false)),
      )
      .limit(1);
    if (!building) throw new Error("No building for society");
    const id = crypto.randomUUID();
    await db.insert(wings).values({
      id,
      tenantId: TENANT_ID,
      buildingId: building.id,
      name: "C",
      createdBy: building.createdBy,
      updatedBy: building.updatedBy,
    });
    wingC = (
      await db.select().from(wings).where(eq(wings.id, id)).limit(1)
    )[0]!;
    console.log("Created wing C");
  }

  const existing = await db
    .select()
    .from(flats)
    .where(and(eq(flats.tenantId, TENANT_ID), eq(flats.isDeleted, false)));
  const byNumber = new Map(existing.map((f) => [f.number, f]));

  let updated = 0;
  let floorsFixed = 0;
  let movedToC = 0;
  let created = 0;
  let named = 0;
  let blank = 0;

  for (const row of rows) {
    let flat = byNumber.get(row.flatNumber);
    if (!flat) {
      const id = crypto.randomUUID();
      await db.insert(flats).values({
        id,
        tenantId: TENANT_ID,
        wingId: wingC.id,
        number: row.flatNumber,
        floor: row.floor,
        detailsJson: JSON.stringify(
          row.owners
            ? { directoryOwners: row.owners }
            : {
                directoryOccupied: true,
                directoryOwners: "Occupied — nameplate not listed",
              },
        ),
        createdBy: wingC.createdBy,
        updatedBy: wingC.updatedBy,
      });
      created += 1;
      if (row.owners) named += 1;
      else blank += 1;
      continue;
    }

    const details = parseDetails(flat.detailsJson);
    if (row.owners) {
      details.directoryOwners = row.owners;
      delete details.directoryOccupied;
      named += 1;
    } else {
      details.directoryOccupied = "true";
      details.directoryOwners =
        details.directoryOwners || "Occupied — nameplate not listed";
      blank += 1;
    }

    const patch: Partial<typeof flats.$inferInsert> = {
      detailsJson: Object.keys(details).length
        ? JSON.stringify(details)
        : flat.detailsJson,
      updatedBy: wingC.updatedBy,
    };

    if (flat.wingId !== wingC.id) {
      patch.wingId = wingC.id;
      movedToC += 1;
    }
    if (flat.floor !== row.floor) {
      patch.floor = row.floor;
      floorsFixed += 1;
    }

    await db.update(flats).set(patch).where(eq(flats.id, flat.id));
    updated += 1;
  }

  // Soft-delete empty wing A if it has no flats left
  const wingA = await db
    .select()
    .from(wings)
    .where(
      and(
        eq(wings.tenantId, TENANT_ID),
        eq(wings.name, "A"),
        eq(wings.isDeleted, false),
      ),
    )
    .limit(1);
  if (wingA[0]) {
    const left = await db
      .select()
      .from(flats)
      .where(
        and(
          eq(flats.tenantId, TENANT_ID),
          eq(flats.wingId, wingA[0].id),
          eq(flats.isDeleted, false),
        ),
      );
    if (left.length === 0) {
      await db
        .update(wings)
        .set({ isDeleted: true, updatedBy: wingC.updatedBy })
        .where(eq(wings.id, wingA[0].id));
      console.log("Soft-deleted empty wing A");
    }
  }

  console.log({
    updated,
    created,
    movedToC,
    floorsFixed,
    named,
    blank,
  });
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
