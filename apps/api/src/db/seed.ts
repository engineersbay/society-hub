import { and, eq } from "drizzle-orm";
import { hashPassword } from "@society-hub/auth";
import { closeDb, db } from "./client";
import { ensurePlatformAdmins } from "./ensure-platform-admins";
import {
  buildings,
  flats,
  residents,
  societies,
  userRoles,
  users,
  wings,
} from "./schema";

function id() {
  return crypto.randomUUID();
}

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const ADMIN_USER_ID = "22222222-2222-2222-2222-222222222222";
const RESIDENT_USER_ID = "33333333-3333-3333-3333-333333333333";
const SUPERADMIN_USER_ID = "77777777-7777-7777-7777-777777777777";
const BUILDING_ID = "44444444-4444-4444-4444-444444444444";
const WING_ID = "55555555-5555-5555-5555-555555555555";
const FLAT_ID = "66666666-6666-6666-6666-666666666666";

const SUPERADMIN_USERNAME = "superadmin";
const SUPERADMIN_PASSWORD = process.env.SUPERADMIN_PASSWORD ?? "Test@1234";
const SUPERADMIN_EMAIL =
  process.env.SUPERADMIN_EMAIL ?? "superadmin@societyhub.local";
const SUPERADMIN_NAME = process.env.SUPERADMIN_NAME ?? "Platform Superadmin";

/**
 * A live, verified owner membership. `activeKey: "Y"` is what marks the row as
 * currently occupying the flat — without it the resident would not appear in
 * the directory, flat occupancy or dashboard counts.
 */
const ACTIVE_OWNER_MEMBERSHIP = {
  isOwner: true,
  residentType: "owner",
  isPrimary: true,
  status: "active",
  verificationStatus: "approved",
  activeKey: "Y",
} as const;

/** Chairperson is a resident of the same flat but must not be a second owner (FR-ONB-2). */
const ACTIVE_FAMILY_MEMBERSHIP = {
  isOwner: false,
  residentType: "family",
  isPrimary: false,
  status: "active",
  verificationStatus: "approved",
  activeKey: "Y",
} as const;

/** Pilot building / wing / flat 101 — recreate after KH fresh wipe. */
async function ensurePilotStructure() {
  const [building] = await db
    .select()
    .from(buildings)
    .where(eq(buildings.id, BUILDING_ID))
    .limit(1);
  if (!building) {
    await db.insert(buildings).values({
      id: BUILDING_ID,
      tenantId: TENANT_ID,
      name: "Tower A",
    });
  } else if (building.isDeleted) {
    await db
      .update(buildings)
      .set({ isDeleted: false, name: "Tower A" })
      .where(eq(buildings.id, BUILDING_ID));
  }

  const [wing] = await db
    .select()
    .from(wings)
    .where(eq(wings.id, WING_ID))
    .limit(1);
  if (!wing) {
    await db.insert(wings).values({
      id: WING_ID,
      tenantId: TENANT_ID,
      buildingId: BUILDING_ID,
      name: "A",
    });
  } else if (wing.isDeleted) {
    await db
      .update(wings)
      .set({ isDeleted: false, buildingId: BUILDING_ID, name: "A" })
      .where(eq(wings.id, WING_ID));
  }

  const [flat] = await db
    .select()
    .from(flats)
    .where(eq(flats.id, FLAT_ID))
    .limit(1);
  if (!flat) {
    const [taken] = await db
      .select()
      .from(flats)
      .where(
        and(
          eq(flats.tenantId, TENANT_ID),
          eq(flats.number, "101"),
          eq(flats.isDeleted, false),
        ),
      )
      .limit(1);
    if (taken && taken.id !== FLAT_ID) {
      await db
        .update(flats)
        .set({ isDeleted: true })
        .where(eq(flats.id, taken.id));
    }
    await db.insert(flats).values({
      id: FLAT_ID,
      tenantId: TENANT_ID,
      wingId: WING_ID,
      number: "101",
    });
  } else if (flat.isDeleted) {
    const [taken] = await db
      .select()
      .from(flats)
      .where(
        and(
          eq(flats.tenantId, TENANT_ID),
          eq(flats.number, "101"),
          eq(flats.isDeleted, false),
        ),
      )
      .limit(1);
    if (taken && taken.id !== FLAT_ID) {
      await db
        .update(flats)
        .set({ isDeleted: true })
        .where(eq(flats.id, taken.id));
    }
    await db
      .update(flats)
      .set({ isDeleted: false, wingId: WING_ID, number: "101" })
      .where(eq(flats.id, FLAT_ID));
  }
}

async function ensureSociety() {
  const existing = await db
    .select()
    .from(societies)
    .where(eq(societies.id, TENANT_ID))
    .limit(1);
  if (existing.length) {
    await ensurePilotStructure();
    return false;
  }

  await db.insert(societies).values({
    id: TENANT_ID,
    name: "Keshav Heights",
    address: "Pilot Society",
    city: "Pune",
    pincode: "411001",
    timezone: "Asia/Kolkata",
  });

  await ensurePilotStructure();

  await db.insert(users).values([
    {
      id: ADMIN_USER_ID,
      phone: "9999999999",
      name: "Society Admin",
      email: "admin@keshav.local",
    },
    {
      id: RESIDENT_USER_ID,
      phone: "8888888888",
      name: "Demo Resident",
      email: "resident@keshav.local",
    },
  ]);

  await db.insert(userRoles).values([
    {
      id: id(),
      tenantId: TENANT_ID,
      userId: ADMIN_USER_ID,
      role: "chairperson",
    },
    {
      id: id(),
      tenantId: TENANT_ID,
      userId: RESIDENT_USER_ID,
      role: "resident",
    },
  ]);

  await db.insert(residents).values({
    id: id(),
    tenantId: TENANT_ID,
    userId: RESIDENT_USER_ID,
    flatId: FLAT_ID,
    ...ACTIVE_OWNER_MEMBERSHIP,
  });

  // President/chairperson is also a resident of the society (dual Admin | Resident use).
  await db.insert(residents).values({
    id: id(),
    tenantId: TENANT_ID,
    userId: ADMIN_USER_ID,
    flatId: FLAT_ID,
    ...ACTIVE_FAMILY_MEMBERSHIP,
  });

  return true;
}

/** Idempotent: restore soft-deleted pilot role + membership for local OTP logins. */
async function ensurePilotRole(
  userId: string,
  role: "chairperson" | "resident",
) {
  const [existing] = await db
    .select()
    .from(userRoles)
    .where(
      and(
        eq(userRoles.tenantId, TENANT_ID),
        eq(userRoles.userId, userId),
        eq(userRoles.role, role),
      ),
    )
    .limit(1);
  if (existing) {
    if (existing.isDeleted) {
      await db
        .update(userRoles)
        .set({ isDeleted: false })
        .where(eq(userRoles.id, existing.id));
    }
    return;
  }
  await db.insert(userRoles).values({
    id: id(),
    tenantId: TENANT_ID,
    userId,
    role,
  });
}

async function ensurePilotMembership(
  userId: string,
  membership:
    | typeof ACTIVE_OWNER_MEMBERSHIP
    | typeof ACTIVE_FAMILY_MEMBERSHIP,
) {
  const [flat] = await db
    .select()
    .from(flats)
    .where(and(eq(flats.id, FLAT_ID), eq(flats.isDeleted, false)))
    .limit(1);
  if (!flat) return;

  const [existing] = await db
    .select()
    .from(residents)
    .where(
      and(
        eq(residents.tenantId, TENANT_ID),
        eq(residents.userId, userId),
        eq(residents.flatId, FLAT_ID),
      ),
    )
    .limit(1);
  if (existing) {
    if (existing.isDeleted || !existing.activeKey) {
      await db
        .update(residents)
        .set({
          ...membership,
          moveOutDate: null,
          moveOutReason: null,
          isDeleted: false,
        })
        .where(eq(residents.id, existing.id));
    }
    return;
  }
  await db.insert(residents).values({
    id: id(),
    tenantId: TENANT_ID,
    userId,
    flatId: FLAT_ID,
    ...membership,
  });
}

/**
 * Local OTP pilots (888… / 999…) can be soft-deleted by KH cleanup.
 * Re-apply them whenever seed runs so DEV_AUTH logins keep working.
 */
async function ensurePilotLogins() {
  const [society] = await db
    .select()
    .from(societies)
    .where(eq(societies.id, TENANT_ID))
    .limit(1);
  if (!society) return;

  await db
    .update(users)
    .set({
      name: "Society Admin",
      email: "admin@keshav.local",
      isDeleted: false,
    })
    .where(eq(users.id, ADMIN_USER_ID));

  const [residentUser] = await db
    .select()
    .from(users)
    .where(eq(users.id, RESIDENT_USER_ID))
    .limit(1);
  if (residentUser) {
    await db
      .update(users)
      .set({
        phone: "8888888888",
        name: "Demo Resident",
        email: "resident@keshav.local",
        isDeleted: false,
      })
      .where(eq(users.id, RESIDENT_USER_ID));
  } else {
    await db.insert(users).values({
      id: RESIDENT_USER_ID,
      phone: "8888888888",
      name: "Demo Resident",
      email: "resident@keshav.local",
    });
  }

  const [adminUser] = await db
    .select()
    .from(users)
    .where(eq(users.id, ADMIN_USER_ID))
    .limit(1);
  if (!adminUser) {
    await db.insert(users).values({
      id: ADMIN_USER_ID,
      phone: "9999999999",
      name: "Society Admin",
      email: "admin@keshav.local",
    });
  } else {
    await db
      .update(users)
      .set({ phone: "9999999999", isDeleted: false })
      .where(eq(users.id, ADMIN_USER_ID));
  }

  await ensurePilotRole(ADMIN_USER_ID, "chairperson");
  await ensurePilotRole(RESIDENT_USER_ID, "resident");
  await ensurePilotMembership(RESIDENT_USER_ID, ACTIVE_OWNER_MEMBERSHIP);
  await ensurePilotMembership(ADMIN_USER_ID, ACTIVE_FAMILY_MEMBERSHIP);
  console.log("Pilot OTP logins ready: 9999999999 (admin), 8888888888 (resident)");
}

/** Idempotent: ensure the seeded chairperson has a flat link for Resident mode. */
async function ensureChairpersonResident() {
  await ensurePilotMembership(ADMIN_USER_ID, ACTIVE_FAMILY_MEMBERSHIP);
}

async function ensureSuperadmin() {
  const passwordHash = await hashPassword(SUPERADMIN_PASSWORD);
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.username, SUPERADMIN_USERNAME))
    .limit(1);

  if (existing) {
    await db
      .update(users)
      .set({
        passwordHash,
        name: SUPERADMIN_NAME,
        email: SUPERADMIN_EMAIL,
        isDeleted: false,
      })
      .where(eq(users.id, existing.id));

    const [role] = await db
      .select()
      .from(userRoles)
      .where(
        and(
          eq(userRoles.userId, existing.id),
          eq(userRoles.role, "superadmin"),
          eq(userRoles.tenantId, TENANT_ID),
        ),
      )
      .limit(1);
    if (!role) {
      await db.insert(userRoles).values({
        id: id(),
        tenantId: TENANT_ID,
        userId: existing.id,
        role: "superadmin",
      });
    }
    return;
  }

  await db.insert(users).values({
    id: SUPERADMIN_USER_ID,
    username: SUPERADMIN_USERNAME,
    passwordHash,
    name: SUPERADMIN_NAME,
    email: SUPERADMIN_EMAIL,
  });

  await db.insert(userRoles).values({
    id: id(),
    tenantId: TENANT_ID,
    userId: SUPERADMIN_USER_ID,
    role: "superadmin",
  });
}

async function main() {
  const created = await ensureSociety();
  await ensureSuperadmin();
  await ensurePlatformAdmins();
  await ensurePilotLogins();
  await ensureChairpersonResident();

  if (created) {
    console.log("Seeded Keshav Heights");
  } else {
    console.log("Keshav Heights already present");
  }
  console.log("Admin phone: 9999999999 (chairperson + resident of flat 101)");
  console.log("Resident phone: 8888888888");
  console.log("Dev OTP code: 123456 (when DEV_AUTH=true)");
  console.log(`Superadmin email: ${SUPERADMIN_EMAIL}`);
  console.log("Superadmin password: (from SUPERADMIN_PASSWORD or default seed)");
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
