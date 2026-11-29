/**
 * Onboard KHC volunteer WhatsApp members as Keshav Heights society admins
 * (chairperson) and issue one-time bootstrap OTPs for Sandesh to share.
 *
 *   DATABASE_URL=... bun run scripts/onboard-khc-volunteers.ts
 */
import { and, eq } from "drizzle-orm";
import { db } from "../src/db/client";
import { societies, users } from "../src/db/schema";
import { addTeamMemberToTenant } from "../src/modules/admin/team-service";
import { issueBootstrapOtp } from "../src/modules/manage/issue-otp";

const TENANT = "11111111-1111-1111-1111-111111111111";

/** Phones visible in KHC volunteer WhatsApp screenshots (Nov 2026). */
const VOLUNTEERS: Array<{ name: string; phone: string; note?: string }> = [
  { name: "Amit Suresh Patil", phone: "9619056677" },
  { name: "Dnyanesh Jadhav", phone: "9323672088" },
  { name: "Mitesh Khandelwal", phone: "9850992747" },
  { name: "Pranam", phone: "7021537887" },
  { name: "Rahul Arjun Nikumbh", phone: "9167092426" },
  { name: "Sagar V Sawant", phone: "9029193436" },
  { name: "Sonusing Shelar", phone: "9730446179" },
  { name: "Vinayak Kadam", phone: "9619530636" },
  { name: "Virendra Berde", phone: "8693867878" },
];

const MISSING_PHONES = [
  "Ajay Dalvi",
  "Mohan Shinde",
  "Nitin",
  "Rohit (C-1503)",
  "Sachin Bolpat",
];

async function main() {
  const [society] = await db
    .select({ id: societies.id, name: societies.name })
    .from(societies)
    .where(and(eq(societies.id, TENANT), eq(societies.isDeleted, false)))
    .limit(1);
  if (!society) throw new Error("Keshav Heights society not found");

  const [actor] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(
      and(eq(users.email, "sandesh@engineersbay.in"), eq(users.isDeleted, false)),
    )
    .limit(1);
  if (!actor) throw new Error("Super Admin sandesh@engineersbay.in not found");

  console.log(`Society: ${society.name}`);
  console.log(`Actor: ${actor.name} (${actor.id})`);
  console.log("");

  const lines: string[] = [
    `*Keshav Heights — SocietyHub Admin access*`,
    ``,
    `App: https://societyhub-client.engineersbay.in`,
    `(or https://societyhub-client.onrender.com)`,
    ``,
    `Login: Phone number → OTP`,
    `Each OTP below works *once* and expires in 24 hours.`,
    `After login, set a PIN under Account for next time.`,
    ``,
  ];

  for (const v of VOLUNTEERS) {
    const added = await addTeamMemberToTenant(TENANT, actor.id, {
      name: v.name,
      phone: v.phone,
      role: "chairperson",
    });
    const otp = await issueBootstrapOtp({
      actorUserId: actor.id,
      phone: v.phone,
    });
    console.log(
      `${v.name} | ${v.phone} | role=${added.role} | OTP=${otp.code}`,
    );
    lines.push(`• ${v.name}`);
    lines.push(`  Phone: ${v.phone}`);
    lines.push(`  OTP: ${otp.code}`);
    lines.push(``);
  }

  lines.push(`_Issued by Sandesh (Super Admin). Do not forward outside this group._`);

  console.log("\n--- WhatsApp message ---\n");
  console.log(lines.join("\n"));
  console.log("\n--- Still need phone numbers ---");
  for (const n of MISSING_PHONES) console.log(`- ${n}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
