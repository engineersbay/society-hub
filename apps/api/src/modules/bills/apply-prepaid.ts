import { and, eq } from "drizzle-orm";
import { db } from "../../db/client";
import { bills, flats } from "../../db/schema";
import { maxPeriodYm } from "./period";

/** After a bill is paid, extend the flat's prepaid through month when coversThroughYm is set. */
export async function applyBillPrepaidCoverage(opts: {
  tenantId: string;
  billId: string;
  actorUserId: string;
}) {
  const [bill] = await db
    .select({
      flatId: bills.flatId,
      coversThroughYm: bills.coversThroughYm,
      collectionId: bills.collectionId,
    })
    .from(bills)
    .where(
      and(
        eq(bills.id, opts.billId),
        eq(bills.tenantId, opts.tenantId),
        eq(bills.isDeleted, false),
      ),
    )
    .limit(1);
  if (!bill?.coversThroughYm || bill.collectionId) return;

  const [flat] = await db
    .select({
      id: flats.id,
      maintenancePaidThroughYm: flats.maintenancePaidThroughYm,
    })
    .from(flats)
    .where(
      and(
        eq(flats.id, bill.flatId),
        eq(flats.tenantId, opts.tenantId),
        eq(flats.isDeleted, false),
      ),
    )
    .limit(1);
  if (!flat) return;

  const next = maxPeriodYm(flat.maintenancePaidThroughYm, bill.coversThroughYm);
  if (!next || next === flat.maintenancePaidThroughYm) return;

  await db
    .update(flats)
    .set({
      maintenancePaidThroughYm: next,
      updatedBy: opts.actorUserId,
    })
    .where(eq(flats.id, flat.id));
}
