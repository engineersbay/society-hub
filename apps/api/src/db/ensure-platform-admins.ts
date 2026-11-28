import { and, eq, sql } from "drizzle-orm";
import { db } from "./client";
import { societies, userRoles, users } from "./schema";

/** Google accounts that may sign in to Manage as platform super admins. */
export const PLATFORM_ADMIN_EMAILS = ["sandeshsalunke55@gmail.com"] as const;

export async function ensurePlatformAdmins(
  emails: readonly string[] = PLATFORM_ADMIN_EMAILS,
) {
  const [society] = await db
    .select({ id: societies.id })
    .from(societies)
    .where(eq(societies.isDeleted, false))
    .limit(1);
  if (!society) return;

  for (const raw of emails) {
    const email = raw.trim().toLowerCase();
    if (!email.includes("@")) continue;

    const [existing] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    const userId = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      await db.insert(users).values({
        id: userId,
        email,
        name: email,
      });
    } else if (existing.isDeleted || existing.email !== email) {
      await db
        .update(users)
        .set({ isDeleted: false, email })
        .where(eq(users.id, existing.id));
    }

    const [role] = await db
      .select({ id: userRoles.id })
      .from(userRoles)
      .where(
        and(
          eq(userRoles.userId, userId),
          eq(userRoles.role, "superadmin"),
          eq(userRoles.isDeleted, false),
        ),
      )
      .limit(1);
    if (!role) {
      await db.insert(userRoles).values({
        id: crypto.randomUUID(),
        tenantId: society.id,
        userId,
        role: "superadmin",
      });
    }
  }
}
