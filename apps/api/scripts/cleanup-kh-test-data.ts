/**
 * Soft-delete Keshav Heights integration-test residue and junk societies.
 * Keeps: flats + directory names, volunteer chairpersons, real residents,
 * platform superadmins.
 *
 *   DATABASE_URL=... bun run scripts/cleanup-kh-test-data.ts
 *   DRY_RUN=1 DATABASE_URL=... bun run scripts/cleanup-kh-test-data.ts
 */
import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { closeDb, db } from "../src/db/client";
import {
  billLineItems,
  bills,
  complaintAttachments,
  complaintComments,
  complaintStatusEvents,
  complaints,
  flats,
  payments,
  residentVehicles,
  residents,
  societies,
  userRoles,
  users,
} from "../src/db/schema";
import { toMysqlDateTime } from "../src/lib/resident-lifecycle";

const KH = "11111111-1111-1111-1111-111111111111";
const dryRun = process.env.DRY_RUN === "1" || process.env.DRY_RUN === "true";

/** Volunteer admins + known real KH people to keep. */
const KEEP_PHONES = new Set([
  "9619056677", // Amit
  "9323672088", // Dnyanesh
  "9850992747", // Mitesh
  "7021537887", // Pranam
  "9167092426", // Rahul
  "9029193436", // Sagar
  "9730446179", // Sonusing
  "9619530636", // Vinayak
  "8693867878", // Virendra
  "9819267292", // Rohit
  "9223398245", // Ajay
  "9004836494", // Mohan
  "7738442965", // Nitin
  "9867461234", // Sachin
  "9702973333", // Uday
  "8169404247", // Sandesh Salunke (gmail)
  "9987220538", // Dinesh Patil
  "9960142927", // Sarvesh
  "8779798677", // Trupti
]);

const KEEP_EMAILS = new Set([
  "sandesh@engineersbay.in",
  "sandeshsalunke55@gmail.com",
  "dptnag87@gmail.com",
  "sarveshdev92@gmail.com",
  "trupti.nagekar23@gmail.com",
]);

function isTestUser(u: {
  name: string | null;
  phone: string | null;
  email: string | null;
}) {
  const email = (u.email ?? "").toLowerCase();
  const phone = (u.phone ?? "").replace(/\D/g, "");
  if (phone && KEEP_PHONES.has(phone)) return false;
  if (email && KEEP_EMAILS.has(email)) return false;
  if (email.endsWith("@example.com") || email.endsWith("@keshav.local")) return true;
  if (phone === "9999999999" || phone === "8888888888") return true;
  const name = (u.name ?? "").toLowerCase();
  if (
    /coverage|csv import|profile newbie|pending name|too many bikes|vehicle resident|flat owner|^sibling$|phone staff|updated name/i.test(
      name,
    )
  ) {
    return true;
  }
  return false;
}

async function main() {
  const now = toMysqlDateTime();
  console.log(dryRun ? "DRY RUN" : "LIVE cleanup");

  const junkSocieties = await db
    .select({ id: societies.id, name: societies.name })
    .from(societies)
    .where(
      and(
        eq(societies.isDeleted, false),
        ne(societies.id, KH),
        or(
          sql`${societies.name} like ${"Coverage Society%"}`,
          sql`${societies.name} like ${"Other Soc%"}`,
          eq(societies.name, "Tester Heights"),
        ),
      ),
    );
  console.log(
    "junk societies",
    junkSocieties.map((s) => s.name),
  );
  if (!dryRun && junkSocieties.length) {
    await db
      .update(societies)
      .set({ isDeleted: true, updatedAt: now })
      .where(
        inArray(
          societies.id,
          junkSocieties.map((s) => s.id),
        ),
      );
  }

  const memberships = await db
    .select({
      residentId: residents.id,
      userId: users.id,
      name: users.name,
      phone: users.phone,
      email: users.email,
      flat: flats.number,
    })
    .from(residents)
    .innerJoin(users, eq(users.id, residents.userId))
    .leftJoin(flats, eq(flats.id, residents.flatId))
    .where(
      and(
        eq(residents.tenantId, KH),
        eq(residents.isDeleted, false),
        isNotNull(residents.activeKey),
      ),
    );

  const toClose = memberships.filter((m) =>
    isTestUser({ name: m.name, phone: m.phone, email: m.email }),
  );
  console.log("close memberships", toClose.length);
  for (const m of toClose) {
    console.log(" -", m.name, m.phone, m.email, "flat", m.flat);
  }

  if (!dryRun) {
    for (const m of toClose) {
      await db
        .update(residents)
        .set({
          status: "moved_out",
          activeKey: null,
          moveOutDate: now,
          moveOutReason: "Pilot cleanup — test data",
          isDeleted: true,
          updatedAt: now,
        })
        .where(eq(residents.id, m.residentId));
      await db
        .update(residentVehicles)
        .set({ isDeleted: true, updatedAt: now })
        .where(
          and(
            eq(residentVehicles.tenantId, KH),
            eq(residentVehicles.userId, m.userId),
            eq(residentVehicles.isDeleted, false),
          ),
        );
      await db
        .update(userRoles)
        .set({ isDeleted: true, updatedAt: now })
        .where(
          and(
            eq(userRoles.tenantId, KH),
            eq(userRoles.userId, m.userId),
            eq(userRoles.role, "resident"),
            eq(userRoles.isDeleted, false),
          ),
        );
    }
  }

  // Soft-delete obvious test flats (not wing-C directory units).
  const testFlats = await db
    .select({ id: flats.id, number: flats.number })
    .from(flats)
    .where(
      and(
        eq(flats.tenantId, KH),
        eq(flats.isDeleted, false),
        or(
          sql`${flats.number} like ${"V-%"}`,
          sql`${flats.number} like ${"H-%"}`,
          sql`${flats.number} like ${"M-%"}`,
        ),
      ),
    );
  console.log(
    "test flats",
    testFlats.map((f) => f.number),
  );
  if (!dryRun && testFlats.length) {
    await db
      .update(flats)
      .set({ isDeleted: true, updatedAt: now })
      .where(
        inArray(
          flats.id,
          testFlats.map((f) => f.id),
        ),
      );
  }

  // Soft-delete pilot test complaints + finance residue (keep real people/flats).
  const [compCount] = await db
    .select({ n: sql<number>`count(*)` })
    .from(complaints)
    .where(and(eq(complaints.tenantId, KH), eq(complaints.isDeleted, false)));
  const [billCount] = await db
    .select({ n: sql<number>`count(*)` })
    .from(bills)
    .where(and(eq(bills.tenantId, KH), eq(bills.isDeleted, false)));
  console.log("soft-delete complaints", Number(compCount?.n ?? 0));
  console.log("soft-delete bills", Number(billCount?.n ?? 0));
  if (!dryRun) {
    for (const [table, label] of [
      [complaintAttachments, "complaint_attachments"],
      [complaintComments, "complaint_comments"],
      [complaintStatusEvents, "complaint_status_events"],
      [complaints, "complaints"],
      [billLineItems, "bill_line_items"],
      [payments, "payments"],
      [bills, "bills"],
    ] as const) {
      const res = await db
        .update(table)
        .set({ isDeleted: true, updatedAt: now })
        .where(and(eq(table.tenantId, KH), eq(table.isDeleted, false)));
      console.log(" ", label, "done", res);
    }
  }

  // Mark nameplate-blank flats as directory-occupied so occupancy is not vacant.
  const blankDir = await db
    .select({ id: flats.id, number: flats.number, detailsJson: flats.detailsJson })
    .from(flats)
    .where(
      and(
        eq(flats.tenantId, KH),
        eq(flats.isDeleted, false),
        or(
          sql`${flats.detailsJson} is null`,
          sql`${flats.detailsJson} not like ${"%directoryOwners%"}`,
        ),
      ),
    );
  console.log(
    "mark directoryOccupied",
    blankDir.map((f) => f.number),
  );
  if (!dryRun) {
    for (const f of blankDir) {
      let details: Record<string, unknown> = {};
      if (f.detailsJson) {
        try {
          details = JSON.parse(f.detailsJson) as Record<string, unknown>;
        } catch {
          details = {};
        }
      }
      details.directoryOccupied = true;
      if (!details.directoryOwners) {
        details.directoryOwners = "Occupied — nameplate not listed";
      }
      await db
        .update(flats)
        .set({ detailsJson: JSON.stringify(details), updatedAt: now })
        .where(eq(flats.id, f.id));
    }
  }

  const remaining = await db
    .select({
      name: users.name,
      phone: users.phone,
      email: users.email,
      flat: flats.number,
    })
    .from(residents)
    .innerJoin(users, eq(users.id, residents.userId))
    .leftJoin(flats, eq(flats.id, residents.flatId))
    .where(
      and(
        eq(residents.tenantId, KH),
        eq(residents.isDeleted, false),
        isNotNull(residents.activeKey),
      ),
    );
  console.log("remaining active KH people", remaining.length);
  for (const r of remaining) {
    console.log(" ✓", r.name, r.phone, r.email, "flat", r.flat);
  }
}

main()
  .then(async () => {
    await closeDb();
  })
  .catch(async (err) => {
    console.error(err);
    await closeDb().catch(() => undefined);
    process.exit(1);
  });
