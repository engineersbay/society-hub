import { beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db/client";
import { otpChallenges, users } from "../../db/schema";
import { issueBootstrapOtp } from "./issue-otp";

describe("issueBootstrapOtp", () => {
  let actorId = "";
  const phone = "8888888888";

  beforeAll(async () => {
    const [u] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.phone, "9999999999"), eq(users.isDeleted, false)))
      .limit(1);
    actorId = u?.id ?? "00000000-0000-0000-0000-000000000001";
  });

  test("returns a code for an onboarded phone and verifies against the challenge", async () => {
    const issued = await issueBootstrapOtp({ actorUserId: actorId, phone });
    expect(issued.phone).toBe(phone);
    expect(issued.code).toMatch(/^\d{6}$/);

    const [challenge] = await db
      .select()
      .from(otpChallenges)
      .where(and(eq(otpChallenges.phone, phone), isNull(otpChallenges.consumedAt)))
      .limit(1);
    expect(challenge).toBeTruthy();
    const ok = await Bun.password.verify(issued.code, challenge!.codeHash);
    expect(ok).toBe(true);
  });

  test("rejects unknown phones", async () => {
    await expect(
      issueBootstrapOtp({ actorUserId: actorId, phone: "7000000099" }),
    ).rejects.toMatchObject({ code: "not_onboarded", status: 404 });
  });
});
