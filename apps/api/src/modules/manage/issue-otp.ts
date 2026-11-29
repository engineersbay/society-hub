import { and, eq, isNull } from "drizzle-orm";
import { requestOtpSchema } from "@society-hub/validation";
import { db } from "../../db/client";
import { otpChallenges, userRoles, users } from "../../db/schema";
import { AppError } from "../../lib/errors";
import { ActivityType, recordActivity } from "../../lib/audit";

function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
}

function nowMysql() {
  return new Date().toISOString().replace("T", " ").replace("Z", "");
}

/**
 * Platform Super Admin issues a one-time OTP for an already-onboarded phone
 * so it can be shared out-of-band (e.g. WhatsApp) when SMS delivery is not used.
 * Code is returned once; prior unused challenges for the phone are consumed.
 */
export async function issueBootstrapOtp(input: {
  actorUserId: string;
  phone: string;
}): Promise<{ phone: string; code: string; expiresAt: string }> {
  const parsed = requestOtpSchema.parse({ phone: normalizePhone(input.phone) });
  const phone = parsed.phone;

  const [user] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.phone, phone), eq(users.isDeleted, false)))
    .limit(1);
  if (!user) {
    throw new AppError(
      404,
      "not_onboarded",
      "Phone is not onboarded — add them to the society team first",
    );
  }

  const [role] = await db
    .select({ tenantId: userRoles.tenantId })
    .from(userRoles)
    .where(and(eq(userRoles.userId, user.id), eq(userRoles.isDeleted, false)))
    .limit(1);

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const codeHash = await Bun.password.hash(code);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    .toISOString()
    .replace("T", " ")
    .replace("Z", "");

  const open = await db
    .select({ id: otpChallenges.id })
    .from(otpChallenges)
    .where(and(eq(otpChallenges.phone, phone), isNull(otpChallenges.consumedAt)));
  for (const row of open) {
    await db
      .update(otpChallenges)
      .set({ consumedAt: nowMysql() })
      .where(eq(otpChallenges.id, row.id));
  }

  await db.insert(otpChallenges).values({
    id: crypto.randomUUID(),
    phone,
    codeHash,
    expiresAt,
  });

  if (role?.tenantId) {
    recordActivity({
      tenantId: role.tenantId,
      actorUserId: input.actorUserId,
      action: ActivityType.USER_OTP_ISSUED,
      entityType: "user",
      entityId: user.id,
      message: `Issued bootstrap OTP for ${user.name ?? phone}`,
      meta: { phone, bootstrap: true },
    });
  }

  return { phone, code, expiresAt: new Date(expiresAt + "Z").toISOString() };
}
