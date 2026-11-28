import { and, eq, sql } from "drizzle-orm";
import { describe, expect, test } from "bun:test";
import { db } from "./client";
import { ensurePlatformAdmins, PLATFORM_ADMIN_EMAILS } from "./ensure-platform-admins";
import { userRoles, users } from "./schema";

const EMAIL = "sandeshsalunke55@gmail.com";

describe("platform admins", () => {
  test("includes the Manage Google account", () => {
    expect(PLATFORM_ADMIN_EMAILS).toContain(EMAIL);
  });

  test("creates a superadmin for the Manage Google account", async () => {
    await ensurePlatformAdmins([EMAIL]);
    await ensurePlatformAdmins([EMAIL]);

    const [user] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${EMAIL}`)
      .limit(1);
    expect(user?.email).toBe(EMAIL);
    expect(user?.isDeleted).toBe(false);

    const roles = await db
      .select()
      .from(userRoles)
      .where(
        and(
          eq(userRoles.userId, user!.id),
          eq(userRoles.role, "superadmin"),
          eq(userRoles.isDeleted, false),
        ),
      );
    expect(roles).toHaveLength(1);
  });
});
