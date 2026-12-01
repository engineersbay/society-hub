import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import type {
  FundChargeRowDto,
  FundChargeStatus,
  FundCollectionDetailDto,
  FundCollectorDto,
  FundDonorKind,
  FundImportResultDto,
  FundImportRowDto,
  FundMaintenanceDto,
  FundReceiptDto,
  FundReductionDto,
  FundReductionKind,
  FundReportDto,
  FundSummaryDto,
  PaymentMethod,
} from "@society-hub/types";
import { db } from "../../db/client";
import {
  bills,
  flats,
  fundCollectionCollectors,
  fundCollections,
  fundReceipts,
  fundReductions,
  fundYears,
  payments,
  users,
  wings,
} from "../../db/schema";
import { AppError } from "../../lib/errors";
import { ActivityType, recordAudit } from "../../lib/audit";
import { generateReceiptNumber } from "../payments/routes";
import { issueCollectionBills } from "../bills/routes";
import { listFlatOccupants } from "../residents/repository";
import {
  computeClosingBalance,
  dateInFy,
  defaultTitleForKind,
  fyLabel,
  fyPeriodMonths,
  makeImportKey,
  monthBucketFromDate,
  periodYmInFy,
  REDUCTION_KIND_LABELS,
} from "./fy";

type PaymentLite = {
  status: string;
  id: string;
  reviewNote: string | null;
  method: string;
  collectorName: string | null;
};

function chargeStatus(
  billStatus: string,
  paymentRows: PaymentLite[],
): {
  status: FundChargeStatus;
  pendingPaymentId: string | null;
  reviewNote: string | null;
  paymentMethod: PaymentMethod | null;
  collectorName: string | null;
} {
  if (billStatus === "paid") {
    const success = paymentRows.find((p) => p.status === "success");
    return {
      status: "received",
      pendingPaymentId: null,
      reviewNote: null,
      paymentMethod: (success?.method as PaymentMethod) ?? null,
      collectorName: success?.collectorName ?? null,
    };
  }
  const pending = paymentRows.find((p) => p.status === "pending");
  if (pending) {
    return {
      status: "awaiting",
      pendingPaymentId: pending.id,
      reviewNote: null,
      paymentMethod: pending.method as PaymentMethod,
      collectorName: pending.collectorName,
    };
  }
  const failed = paymentRows.find((p) => p.status === "failed");
  if (failed) {
    return {
      status: "rejected",
      pendingPaymentId: null,
      reviewNote: failed.reviewNote,
      paymentMethod: failed.method as PaymentMethod,
      collectorName: failed.collectorName,
    };
  }
  const success = paymentRows.find((p) => p.status === "success");
  if (success) {
    return {
      status: "received",
      pendingPaymentId: null,
      reviewNote: null,
      paymentMethod: success.method as PaymentMethod,
      collectorName: success.collectorName,
    };
  }
  return {
    status: "unpaid",
    pendingPaymentId: null,
    reviewNote: null,
    paymentMethod: null,
    collectorName: null,
  };
}

async function openingBalance(tenantId: string, fy: number): Promise<number> {
  const [row] = await db
    .select()
    .from(fundYears)
    .where(
      and(
        eq(fundYears.tenantId, tenantId),
        eq(fundYears.fyStartYear, fy),
        eq(fundYears.isDeleted, false),
      ),
    )
    .limit(1);
  return row?.openingBalancePaise ?? 0;
}

async function loadCollections(tenantId: string, fy: number) {
  return db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.fyStartYear, fy),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .orderBy(desc(fundCollections.createdAt));
}

async function loadReductions(tenantId: string, fy: number) {
  return db
    .select()
    .from(fundReductions)
    .where(
      and(
        eq(fundReductions.tenantId, tenantId),
        eq(fundReductions.fyStartYear, fy),
        eq(fundReductions.isDeleted, false),
      ),
    )
    .orderBy(desc(fundReductions.spentOn));
}

async function loadReceiptsForCollections(
  tenantId: string,
  collectionIds: string[],
) {
  if (collectionIds.length === 0) return [];
  return db
    .select()
    .from(fundReceipts)
    .where(
      and(
        eq(fundReceipts.tenantId, tenantId),
        inArray(fundReceipts.collectionId, collectionIds),
        eq(fundReceipts.isDeleted, false),
      ),
    );
}

type BillPayRow = {
  bill: typeof bills.$inferSelect;
  flatNumber: string;
  wingName: string | null;
  payments: Array<typeof payments.$inferSelect>;
};

async function loadBillsWithPayments(
  tenantId: string,
  opts: { fy: number; collectionId?: string | null; maintenanceOnly?: boolean },
): Promise<BillPayRow[]> {
  const billRows = await db
    .select({
      bill: bills,
      flatNumber: flats.number,
      wingName: wings.name,
    })
    .from(bills)
    .innerJoin(flats, eq(flats.id, bills.flatId))
    .leftJoin(wings, eq(wings.id, flats.wingId))
    .where(
      and(
        eq(bills.tenantId, tenantId),
        eq(bills.isDeleted, false),
        ne(bills.status, "void"),
        ne(bills.status, "corrected"),
      ),
    );

  let filtered = billRows;
  if (opts.maintenanceOnly) {
    filtered = billRows.filter(
      (r) => !r.bill.collectionId && periodYmInFy(r.bill.periodYm, opts.fy),
    );
  } else if (opts.collectionId) {
    filtered = billRows.filter((r) => r.bill.collectionId === opts.collectionId);
  }

  const billIds = filtered.map((r) => r.bill.id);
  const paymentRows =
    billIds.length === 0
      ? []
      : await db
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.tenantId, tenantId),
              inArray(payments.billId, billIds),
              eq(payments.isDeleted, false),
            ),
          )
          .orderBy(desc(payments.createdAt));

  const byBill = new Map<string, Array<typeof payments.$inferSelect>>();
  for (const p of paymentRows) {
    if (!p.billId) continue;
    const list = byBill.get(p.billId) ?? [];
    list.push(p);
    byBill.set(p.billId, list);
  }

  return filtered.map((r) => ({
    bill: r.bill,
    flatNumber: r.flatNumber,
    wingName: r.wingName,
    payments: byBill.get(r.bill.id) ?? [],
  }));
}

function toChargeRow(
  row: BillPayRow,
  collectionTitle: string | null,
  residentName: string | null,
): FundChargeRowDto {
  const { status, pendingPaymentId, reviewNote, paymentMethod, collectorName } =
    chargeStatus(row.bill.status, row.payments);
  return {
    billId: row.bill.id,
    flatId: row.bill.flatId,
    flatNumber: row.flatNumber,
    wingName: row.wingName,
    periodYm: row.bill.periodYm,
    amountPaise: row.bill.amountPaise,
    status,
    pendingPaymentId,
    collectionId: row.bill.collectionId,
    collectionTitle,
    residentName,
    reviewNote,
    paymentMethod,
    collectorName,
  };
}

function sumReceivedInFy(
  rows: BillPayRow[],
  fy: number,
): { received: number; awaiting: number; issued: number } {
  let received = 0;
  let awaiting = 0;
  let issued = 0;
  for (const row of rows) {
    issued += row.bill.amountPaise;
    const { status } = chargeStatus(row.bill.status, row.payments);
    if (status === "awaiting") {
      awaiting += row.bill.amountPaise;
    }
    for (const p of row.payments) {
      if (p.status === "success" && dateInFy(p.createdAt, fy)) {
        received += p.amountPaise;
      }
    }
  }
  return { received, awaiting, issued };
}

function toReductionDto(
  row: typeof fundReductions.$inferSelect,
  collectionTitle: string | null,
): FundReductionDto {
  return {
    id: row.id,
    fyStartYear: row.fyStartYear,
    collectionId: row.collectionId,
    collectionTitle,
    kind: row.kind as FundReductionKind,
    title: row.title,
    amountPaise: row.amountPaise,
    spentOn: row.spentOn,
    note: row.note,
    payeeUserId: row.payeeUserId,
    payeeName: row.payeeName,
    createdAt: row.createdAt,
  };
}

function toReceiptDto(
  row: typeof fundReceipts.$inferSelect,
  flatNumber: string | null = null,
): FundReceiptDto {
  return {
    id: row.id,
    collectionId: row.collectionId,
    amountPaise: row.amountPaise,
    donorKind: (row.donorKind ?? "external") as FundDonorKind,
    flatId: row.flatId,
    flatNumber,
    donorName: row.donorName,
    donorLabel: row.donorLabel,
    note: row.note,
    receivedOn: row.receivedOn,
    createdAt: row.createdAt,
  };
}

async function loadCollectors(
  tenantId: string,
  collectionId: string,
): Promise<FundCollectorDto[]> {
  const rows = await db
    .select()
    .from(fundCollectionCollectors)
    .where(
      and(
        eq(fundCollectionCollectors.tenantId, tenantId),
        eq(fundCollectionCollectors.collectionId, collectionId),
        eq(fundCollectionCollectors.isDeleted, false),
      ),
    )
    .orderBy(asc(fundCollectionCollectors.sortOrder));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    sortOrder: r.sortOrder,
  }));
}

async function enrichReceipts(
  tenantId: string,
  rows: Array<typeof fundReceipts.$inferSelect>,
): Promise<FundReceiptDto[]> {
  const flatIds = [
    ...new Set(rows.map((r) => r.flatId).filter((id): id is string => Boolean(id))),
  ];
  const flatNumberById = new Map<string, string>();
  if (flatIds.length > 0) {
    const flatRows = await db
      .select({ id: flats.id, number: flats.number })
      .from(flats)
      .where(and(eq(flats.tenantId, tenantId), inArray(flats.id, flatIds)));
    for (const f of flatRows) flatNumberById.set(f.id, f.number);
  }
  return rows.map((r) =>
    toReceiptDto(r, r.flatId ? (flatNumberById.get(r.flatId) ?? null) : null),
  );
}

export async function buildFundSummary(
  tenantId: string,
  fy: number,
  opts?: { flatId?: string | null; userId?: string },
): Promise<FundSummaryDto> {
  const opening = await openingBalance(tenantId, fy);
  const collections = await loadCollections(tenantId, fy);
  const collectionIds = collections.map((c) => c.id);
  const titleById = new Map(collections.map((c) => [c.id, c.title]));

  const maintenanceRows = await loadBillsWithPayments(tenantId, {
    fy,
    maintenanceOnly: true,
  });
  const maint = sumReceivedInFy(maintenanceRows, fy);

  const allCollectionBillRows: BillPayRow[] = [];
  const collectionCards = [];
  const receipts = await loadReceiptsForCollections(tenantId, collectionIds);
  const receiptsByCollection = new Map<string, number>();
  const receiptCountByCollection = new Map<string, number>();
  for (const r of receipts) {
    receiptCountByCollection.set(
      r.collectionId,
      (receiptCountByCollection.get(r.collectionId) ?? 0) + 1,
    );
    if (!dateInFy(r.receivedOn, fy)) continue;
    receiptsByCollection.set(
      r.collectionId,
      (receiptsByCollection.get(r.collectionId) ?? 0) + r.amountPaise,
    );
  }

  const reductions = await loadReductions(tenantId, fy);
  const reductionCountByCollection = new Map<string, number>();
  for (const r of reductions) {
    if (!r.collectionId) continue;
    reductionCountByCollection.set(
      r.collectionId,
      (reductionCountByCollection.get(r.collectionId) ?? 0) + 1,
    );
  }

  for (const c of collections) {
    const rows = await loadBillsWithPayments(tenantId, {
      fy,
      collectionId: c.id,
    });
    allCollectionBillRows.push(...rows);
    const stats = sumReceivedInFy(rows, fy);
    const outstanding = Math.max(0, stats.issued - stats.received - stats.awaiting);
    const hasEntries =
      rows.length > 0 ||
      (receiptCountByCollection.get(c.id) ?? 0) > 0 ||
      (reductionCountByCollection.get(c.id) ?? 0) > 0;
    collectionCards.push({
      id: c.id,
      title: c.title,
      fyStartYear: c.fyStartYear,
      status: c.status,
      perFlatPaise: c.perFlatPaise,
      targetPaise: c.targetPaise,
      issuedPaise: stats.issued,
      collectedPaise: stats.received,
      awaitingPaise: stats.awaiting,
      outstandingPaise: outstanding,
      donationsPaise: receiptsByCollection.get(c.id) ?? 0,
      hasEntries,
    });
  }

  const receiptsInFy = receipts.filter((r) => dateInFy(r.receivedOn, fy));
  const receiptsPaise = receiptsInFy.reduce((s, r) => s + r.amountPaise, 0);

  const reductionsInFy = reductions.filter((r) => dateInFy(r.spentOn, fy));
  const reductionsPaise = reductionsInFy.reduce((s, r) => s + r.amountPaise, 0);

  const collectionsCollected = sumReceivedInFy(allCollectionBillRows, fy).received;
  const { collectedPaise, closingBalancePaise } = computeClosingBalance({
    openingBalancePaise: opening,
    receivedPaymentsPaise: maint.received + collectionsCollected,
    receiptsPaise,
    reductionsPaise,
  });

  const awaitingPaise =
    maint.awaiting +
    collectionCards.reduce((s, c) => s + c.awaitingPaise, 0);

  const inflows = [
    {
      key: "maintenance",
      label: "Maintenance",
      amountPaise: maint.received,
      targetPaise: null as number | null,
    },
    ...collectionCards.map((c) => ({
      key: c.id,
      label: c.title,
      amountPaise: c.collectedPaise,
      targetPaise: c.targetPaise,
    })),
  ];
  if (receiptsPaise > 0) {
    inflows.push({
      key: "receipts",
      label: "Donations & receipts",
      amountPaise: receiptsPaise,
      targetPaise: null,
    });
  }

  const byKind = new Map<string, number>();
  const otherTitles = new Map<string, number>();
  for (const r of reductionsInFy) {
    if (r.kind === "other") {
      otherTitles.set(r.title, (otherTitles.get(r.title) ?? 0) + r.amountPaise);
    } else {
      byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + r.amountPaise);
    }
  }
  const reductionsByKind = [
    ...[...byKind.entries()].map(([kind, amountPaise]) => ({
      kind: kind as FundReductionKind,
      label: REDUCTION_KIND_LABELS[kind] ?? kind,
      amountPaise,
    })),
    ...[...otherTitles.entries()].map(([title, amountPaise]) => ({
      kind: "other_title" as const,
      label: title,
      amountPaise,
    })),
  ];

  const months = fyPeriodMonths(fy).map((m) => {
    let receivedPaise = 0;
    let reducedPaise = 0;
    for (const row of [...maintenanceRows, ...allCollectionBillRows]) {
      for (const p of row.payments) {
        if (
          p.status === "success" &&
          monthBucketFromDate(p.createdAt) === m.periodYm
        ) {
          receivedPaise += p.amountPaise;
        }
      }
    }
    for (const r of receiptsInFy) {
      if (monthBucketFromDate(r.receivedOn) === m.periodYm) {
        receivedPaise += r.amountPaise;
      }
    }
    for (const r of reductionsInFy) {
      if (monthBucketFromDate(r.spentOn) === m.periodYm) {
        reducedPaise += r.amountPaise;
      }
    }
    return {
      periodYm: m.periodYm,
      label: m.label,
      receivedPaise,
      reducedPaise,
    };
  });

  let yourDuesPaise = 0;
  if (opts?.flatId) {
    const own = [...maintenanceRows, ...allCollectionBillRows].filter(
      (r) => r.bill.flatId === opts.flatId,
    );
    for (const row of own) {
      const { status } = chargeStatus(row.bill.status, row.payments);
      if (status === "unpaid" || status === "awaiting" || status === "rejected") {
        yourDuesPaise += row.bill.amountPaise;
      }
    }
  }

  let paidToYouPaise = 0;
  if (opts?.userId) {
    paidToYouPaise = reductionsInFy
      .filter((r) => r.payeeUserId === opts.userId)
      .reduce((s, r) => s + r.amountPaise, 0);
  }

  void titleById;

  return {
    fyStartYear: fy,
    fyLabel: fyLabel(fy),
    openingBalancePaise: opening,
    maintenanceCollectedPaise: maint.received,
    collectionsCollectedPaise: collectionsCollected,
    receiptsPaise,
    collectedPaise,
    awaitingPaise,
    reductionsPaise,
    closingBalancePaise,
    collections: collectionCards,
    inflows,
    reductionsByKind,
    months,
    yourDuesPaise,
    paidToYouPaise,
  };
}

export async function buildFundReport(
  tenantId: string,
  fy: number,
  opts: {
    includeFlatAppendix: boolean;
    flatId?: string | null;
    userId?: string;
  },
): Promise<FundReportDto> {
  const summary = await buildFundSummary(tenantId, fy, opts);
  const collections = await loadCollections(tenantId, fy);
  const titleById = new Map(collections.map((c) => [c.id, c.title]));
  const reductions = (await loadReductions(tenantId, fy))
    .filter((r) => dateInFy(r.spentOn, fy))
    .map((r) => toReductionDto(r, r.collectionId ? titleById.get(r.collectionId) ?? null : null));

  const maintenanceRows = await loadBillsWithPayments(tenantId, {
    fy,
    maintenanceOnly: true,
  });
  const collectionRows: BillPayRow[] = [];
  for (const c of collections) {
    collectionRows.push(
      ...(await loadBillsWithPayments(tenantId, { fy, collectionId: c.id })),
    );
  }

  const allRows = [...maintenanceRows, ...collectionRows];
  const yourCharges: FundChargeRowDto[] = [];
  if (opts.flatId) {
    for (const row of allRows.filter((r) => r.bill.flatId === opts.flatId)) {
      const title = row.bill.collectionId
        ? titleById.get(row.bill.collectionId) ?? null
        : "Maintenance";
      yourCharges.push(toChargeRow(row, title, null));
    }
  }

  let flatAppendix: FundChargeRowDto[] | null = null;
  if (opts.includeFlatAppendix) {
    flatAppendix = [];
    for (const row of allRows) {
      const title = row.bill.collectionId
        ? titleById.get(row.bill.collectionId) ?? null
        : "Maintenance";
      const occupants = await listFlatOccupants(tenantId, row.bill.flatId);
      const owner = occupants.find((o) => o.residentType === "owner");
      flatAppendix.push(toChargeRow(row, title, owner?.name ?? null));
    }
  }

  const paidToYou = opts.userId
    ? reductions.filter((r) => r.payeeUserId === opts.userId)
    : [];

  return {
    ...summary,
    reductions,
    flatAppendix,
    yourCharges,
    paidToYou,
  };
}

export async function getMaintenanceLedger(
  tenantId: string,
  fy: number,
  flatId?: string | null,
): Promise<FundMaintenanceDto> {
  const rows = await loadBillsWithPayments(tenantId, { fy, maintenanceOnly: true });
  const scoped = flatId ? rows.filter((r) => r.bill.flatId === flatId) : rows;
  const stats = sumReceivedInFy(rows, fy);
  const charges: FundChargeRowDto[] = [];
  for (const row of scoped) {
    const occupants = flatId
      ? []
      : await listFlatOccupants(tenantId, row.bill.flatId);
    const owner = occupants.find((o) => o.residentType === "owner");
    charges.push(toChargeRow(row, "Maintenance", owner?.name ?? null));
  }
  return {
    fyStartYear: fy,
    billedPaise: stats.issued,
    collectedPaise: stats.received,
    awaitingPaise: stats.awaiting,
    outstandingPaise: Math.max(0, stats.issued - stats.received - stats.awaiting),
    charges,
  };
}

export async function getCollectionDetail(
  tenantId: string,
  collectionId: string,
  opts: { isStaff: boolean; flatId?: string | null },
): Promise<FundCollectionDetailDto> {
  const [c] = await db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.id, collectionId),
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .limit(1);
  if (!c) throw new AppError(404, "not_found", "Collection not found");

  const rows = await loadBillsWithPayments(tenantId, {
    fy: c.fyStartYear,
    collectionId: c.id,
  });
  const stats = sumReceivedInFy(rows, c.fyStartYear);
  const receiptRows = await loadReceiptsForCollections(tenantId, [c.id]);
  const receipts = await enrichReceipts(tenantId, receiptRows);
  const donationsPaise = receipts.reduce((s, r) => s + r.amountPaise, 0);
  const collectors = await loadCollectors(tenantId, c.id);
  const reductions = (
    await db
      .select()
      .from(fundReductions)
      .where(
        and(
          eq(fundReductions.tenantId, tenantId),
          eq(fundReductions.collectionId, c.id),
          eq(fundReductions.isDeleted, false),
        ),
      )
  ).map((r) => toReductionDto(r, c.title));

  const chargeSource = opts.isStaff
    ? rows
    : rows.filter((r) => opts.flatId && r.bill.flatId === opts.flatId);

  const charges: FundChargeRowDto[] = [];
  for (const row of chargeSource) {
    let residentName: string | null = null;
    if (opts.isStaff) {
      const occupants = await listFlatOccupants(tenantId, row.bill.flatId);
      residentName = occupants.find((o) => o.residentType === "owner")?.name ?? null;
    }
    charges.push(toChargeRow(row, c.title, residentName));
  }

  return {
    id: c.id,
    title: c.title,
    notes: c.notes,
    fyStartYear: c.fyStartYear,
    status: c.status,
    perFlatPaise: c.perFlatPaise,
    targetPaise: c.targetPaise,
    acceptGpay: c.acceptGpay,
    acceptCash: c.acceptCash,
    collectors,
    issuedPaise: stats.issued,
    collectedPaise: stats.received,
    awaitingPaise: stats.awaiting,
    outstandingPaise: Math.max(0, stats.issued - stats.received - stats.awaiting),
    donationsPaise,
    receipts,
    reductions,
    charges,
  };
}

export async function createCollection(
  tenantId: string,
  actorUserId: string,
  input: {
    fy: number;
    title: string;
    notes?: string | null;
    perFlatPaise?: number | null;
    targetPaise?: number | null;
    acceptGpay?: boolean;
    acceptCash?: boolean;
    collectors?: string[];
  },
) {
  const acceptGpay = input.acceptGpay !== false;
  const acceptCash = Boolean(input.acceptCash);
  const collectorNames = (input.collectors ?? [])
    .map((n) => n.trim())
    .filter(Boolean);
  if (!acceptGpay && !acceptCash) {
    throw new AppError(
      400,
      "methods_required",
      "Turn on Google Pay and/or Cash",
    );
  }
  if (acceptCash && collectorNames.length === 0) {
    throw new AppError(
      400,
      "collectors_required",
      "Add at least one cash collector name",
    );
  }

  const id = crypto.randomUUID();
  await db.insert(fundCollections).values({
    id,
    tenantId,
    fyStartYear: input.fy,
    title: input.title.trim(),
    notes: input.notes?.trim() || null,
    perFlatPaise: input.perFlatPaise ?? null,
    targetPaise: input.targetPaise ?? null,
    acceptGpay,
    acceptCash,
    status: "open",
    createdBy: actorUserId,
    updatedBy: actorUserId,
  });
  if (acceptCash) {
    for (let i = 0; i < collectorNames.length; i++) {
      await db.insert(fundCollectionCollectors).values({
        id: crypto.randomUUID(),
        tenantId,
        collectionId: id,
        name: collectorNames[i]!,
        sortOrder: i,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      });
    }
  }
  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_COLLECTION_CREATED,
    entityType: "fund_collection",
    entityId: id,
    message: `Started collection ${input.title}`,
    meta: {
      fy: input.fy,
      acceptGpay,
      acceptCash,
      collectorCount: collectorNames.length,
    },
  });
  return getCollectionDetail(tenantId, id, { isStaff: true });
}

export async function issueCollection(
  tenantId: string,
  actorUserId: string,
  collectionId: string,
  flatIds?: string[],
) {
  const detail = await getCollectionDetail(tenantId, collectionId, {
    isStaff: true,
  });
  if (detail.status === "closed") {
    throw new AppError(400, "collection_closed", "Collection is closed");
  }
  if (!detail.perFlatPaise || detail.perFlatPaise < 1) {
    throw new AppError(
      400,
      "no_per_flat_amount",
      "Set a per-flat amount before issuing bills",
    );
  }
  const result = await issueCollectionBills({
    tenantId,
    actorUserId,
    collectionId,
    title: detail.title,
    fyStartYear: detail.fyStartYear,
    amountPaise: detail.perFlatPaise,
    flatIds,
  });
  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_BILLS_ISSUED,
    entityType: "fund_collection",
    entityId: collectionId,
    message: `Issued ${result.created} bill(s) for ${detail.title}`,
    meta: result,
  });
  return result;
}

export async function closeCollection(
  tenantId: string,
  actorUserId: string,
  collectionId: string,
) {
  const [c] = await db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.id, collectionId),
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .limit(1);
  if (!c) throw new AppError(404, "not_found", "Collection not found");
  await db
    .update(fundCollections)
    .set({ status: "closed", updatedBy: actorUserId })
    .where(eq(fundCollections.id, collectionId));
  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_COLLECTION_CLOSED,
    entityType: "fund_collection",
    entityId: collectionId,
    message: `Closed collection ${c.title}`,
  });
  return getCollectionDetail(tenantId, collectionId, { isStaff: true });
}

async function assertCollectionEmpty(tenantId: string, collectionId: string) {
  const billRows = await db
    .select({ id: bills.id })
    .from(bills)
    .where(
      and(
        eq(bills.tenantId, tenantId),
        eq(bills.collectionId, collectionId),
        eq(bills.isDeleted, false),
        ne(bills.status, "void"),
        ne(bills.status, "corrected"),
      ),
    )
    .limit(1);
  if (billRows.length > 0) {
    throw new AppError(
      400,
      "collection_has_entries",
      "Cannot change a collection that already has bills",
    );
  }
  const receiptRows = await db
    .select({ id: fundReceipts.id })
    .from(fundReceipts)
    .where(
      and(
        eq(fundReceipts.tenantId, tenantId),
        eq(fundReceipts.collectionId, collectionId),
        eq(fundReceipts.isDeleted, false),
      ),
    )
    .limit(1);
  if (receiptRows.length > 0) {
    throw new AppError(
      400,
      "collection_has_entries",
      "Cannot change a collection that already has donations",
    );
  }
  const reductionRows = await db
    .select({ id: fundReductions.id })
    .from(fundReductions)
    .where(
      and(
        eq(fundReductions.tenantId, tenantId),
        eq(fundReductions.collectionId, collectionId),
        eq(fundReductions.isDeleted, false),
      ),
    )
    .limit(1);
  if (reductionRows.length > 0) {
    throw new AppError(
      400,
      "collection_has_entries",
      "Cannot change a collection that already has reductions",
    );
  }
}

export async function updateCollection(
  tenantId: string,
  actorUserId: string,
  collectionId: string,
  input: {
    title: string;
    notes?: string | null;
    perFlatPaise?: number | null;
    targetPaise?: number | null;
    acceptGpay?: boolean;
    acceptCash?: boolean;
    collectors?: string[];
  },
) {
  const [c] = await db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.id, collectionId),
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .limit(1);
  if (!c) throw new AppError(404, "not_found", "Collection not found");
  await assertCollectionEmpty(tenantId, collectionId);

  const acceptGpay = input.acceptGpay !== false;
  const acceptCash = Boolean(input.acceptCash);
  const collectorNames = (input.collectors ?? [])
    .map((n) => n.trim())
    .filter(Boolean);
  if (!acceptGpay && !acceptCash) {
    throw new AppError(
      400,
      "methods_required",
      "Turn on Google Pay and/or Cash",
    );
  }
  if (acceptCash && collectorNames.length === 0) {
    throw new AppError(
      400,
      "collectors_required",
      "Add at least one cash collector name",
    );
  }

  await db
    .update(fundCollections)
    .set({
      title: input.title.trim(),
      notes: input.notes?.trim() || null,
      perFlatPaise: input.perFlatPaise ?? null,
      targetPaise: input.targetPaise ?? null,
      acceptGpay,
      acceptCash,
      updatedBy: actorUserId,
    })
    .where(eq(fundCollections.id, collectionId));

  await db
    .update(fundCollectionCollectors)
    .set({ isDeleted: true, updatedBy: actorUserId })
    .where(
      and(
        eq(fundCollectionCollectors.tenantId, tenantId),
        eq(fundCollectionCollectors.collectionId, collectionId),
        eq(fundCollectionCollectors.isDeleted, false),
      ),
    );
  if (acceptCash) {
    for (let i = 0; i < collectorNames.length; i++) {
      await db.insert(fundCollectionCollectors).values({
        id: crypto.randomUUID(),
        tenantId,
        collectionId,
        name: collectorNames[i]!,
        sortOrder: i,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      });
    }
  }

  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_COLLECTION_UPDATED,
    entityType: "fund_collection",
    entityId: collectionId,
    message: `Updated collection ${input.title}`,
    meta: { acceptGpay, acceptCash, collectorCount: collectorNames.length },
  });
  return getCollectionDetail(tenantId, collectionId, { isStaff: true });
}

export async function deleteCollection(
  tenantId: string,
  actorUserId: string,
  collectionId: string,
) {
  const [c] = await db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.id, collectionId),
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .limit(1);
  if (!c) throw new AppError(404, "not_found", "Collection not found");
  await assertCollectionEmpty(tenantId, collectionId);

  await db
    .update(fundCollectionCollectors)
    .set({ isDeleted: true, updatedBy: actorUserId })
    .where(
      and(
        eq(fundCollectionCollectors.tenantId, tenantId),
        eq(fundCollectionCollectors.collectionId, collectionId),
        eq(fundCollectionCollectors.isDeleted, false),
      ),
    );
  await db
    .update(fundCollections)
    .set({ isDeleted: true, updatedBy: actorUserId })
    .where(eq(fundCollections.id, collectionId));

  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_COLLECTION_DELETED,
    entityType: "fund_collection",
    entityId: collectionId,
    message: `Deleted collection ${c.title}`,
  });
  return { ok: true as const };
}

export async function addReceipt(
  tenantId: string,
  actorUserId: string,
  collectionId: string,
  input: {
    amountPaise: number;
    donorKind?: FundDonorKind;
    flatId?: string | null;
    donorName?: string | null;
    donorLabel?: string | null;
    note?: string | null;
    receivedOn: string;
  },
) {
  const [c] = await db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.id, collectionId),
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .limit(1);
  if (!c) throw new AppError(404, "not_found", "Collection not found");
  if (c.status === "closed") {
    throw new AppError(400, "collection_closed", "Collection is closed");
  }

  const donorKind: FundDonorKind = input.donorKind ?? "external";
  let flatId: string | null = null;
  let donorName: string | null = input.donorName?.trim() || null;
  let donorLabel: string | null = input.donorLabel?.trim() || null;
  let flatNumber: string | null = null;

  if (donorKind === "flat") {
    if (!input.flatId) {
      throw new AppError(400, "flat_required", "Pick a flat for a flat-owner donation");
    }
    const [flat] = await db
      .select()
      .from(flats)
      .where(
        and(
          eq(flats.id, input.flatId),
          eq(flats.tenantId, tenantId),
          eq(flats.isDeleted, false),
        ),
      )
      .limit(1);
    if (!flat) throw new AppError(404, "not_found", "Flat not found");
    flatId = flat.id;
    flatNumber = flat.number;
    const occupants = await listFlatOccupants(tenantId, flat.id);
    const owner = occupants.find((o) => o.residentType === "owner");
    donorName = owner?.name?.trim() || donorName || null;
    donorLabel = null;
  } else {
    if (!donorName) {
      throw new AppError(400, "donor_name_required", "Donor name is required");
    }
    if (!donorLabel) {
      throw new AppError(
        400,
        "donor_label_required",
        "Say who they are (Politician, Builder, or other)",
      );
    }
  }

  const id = crypto.randomUUID();
  await db.insert(fundReceipts).values({
    id,
    tenantId,
    collectionId,
    amountPaise: input.amountPaise,
    donorKind,
    flatId,
    donorName,
    donorLabel,
    note: input.note?.trim() || null,
    receivedOn: input.receivedOn,
    createdBy: actorUserId,
    updatedBy: actorUserId,
  });
  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_RECEIPT_RECORDED,
    entityType: "fund_receipt",
    entityId: id,
    message: `Recorded donation for ${c.title}`,
    meta: { amountPaise: input.amountPaise, donorKind },
  });
  return toReceiptDto(
    (
      await db.select().from(fundReceipts).where(eq(fundReceipts.id, id)).limit(1)
    )[0]!,
    flatNumber,
  );
}

export async function submitCashClaim(
  tenantId: string,
  actorUserId: string,
  flatId: string | null | undefined,
  collectionId: string,
  collectorId: string,
) {
  if (!flatId) {
    throw new AppError(404, "not_found", "No flat on your account");
  }
  const [c] = await db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.id, collectionId),
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .limit(1);
  if (!c) throw new AppError(404, "not_found", "Collection not found");
  if (c.status === "closed") {
    throw new AppError(400, "collection_closed", "Collection is closed");
  }
  if (!c.acceptCash) {
    throw new AppError(
      400,
      "cash_disabled",
      "Cash is not enabled for this collection",
    );
  }

  const [collector] = await db
    .select()
    .from(fundCollectionCollectors)
    .where(
      and(
        eq(fundCollectionCollectors.id, collectorId),
        eq(fundCollectionCollectors.collectionId, collectionId),
        eq(fundCollectionCollectors.tenantId, tenantId),
        eq(fundCollectionCollectors.isDeleted, false),
      ),
    )
    .limit(1);
  if (!collector) {
    throw new AppError(400, "collector_invalid", "Collector is not on this collection");
  }

  const [bill] = await db
    .select()
    .from(bills)
    .where(
      and(
        eq(bills.tenantId, tenantId),
        eq(bills.collectionId, collectionId),
        eq(bills.flatId, flatId),
        eq(bills.isDeleted, false),
        ne(bills.status, "void"),
        ne(bills.status, "corrected"),
      ),
    )
    .limit(1);
  if (!bill) throw new AppError(404, "not_found", "Bill not found");
  if (bill.status === "paid") {
    throw new AppError(400, "already_paid", "Bill is already paid");
  }

  const [pending] = await db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.billId, bill.id),
        eq(payments.status, "pending"),
        eq(payments.isDeleted, false),
      ),
    )
    .limit(1);
  if (pending) {
    throw new AppError(
      400,
      "already_pending",
      "A payment is already waiting for admin review",
    );
  }

  const id = crypto.randomUUID();
  await db.insert(payments).values({
    id,
    tenantId,
    billId: bill.id,
    flatId: bill.flatId,
    amountPaise: bill.amountPaise,
    method: "cash",
    status: "pending",
    collectorId: collector.id,
    collectorName: collector.name,
    createdBy: actorUserId,
    updatedBy: actorUserId,
  });

  await recordAudit({
    tenantId,
    actorUserId,
    action: "payment.proof_submitted",
    entityType: "payment",
    entityId: id,
    meta: {
      billId: bill.id,
      method: "cash",
      collectorId: collector.id,
    },
  });

  const [flat] = await db.select().from(flats).where(eq(flats.id, bill.flatId)).limit(1);
  const [row] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
  return {
    id: row!.id,
    billId: row!.billId,
    flatId: row!.flatId,
    flatNumber: flat?.number ?? null,
    amountPaise: row!.amountPaise,
    method: row!.method,
    status: row!.status,
    receiptNumber: row!.receiptNumber,
    proofUrl: null as string | null,
    reviewNote: row!.reviewNote,
    collectorId: row!.collectorId,
    collectorName: row!.collectorName,
    createdAt: row!.createdAt,
  };
}

/** Resolve collector for staff office record against a fund collection bill. */
export async function resolveCollectionCollector(
  tenantId: string,
  collectionId: string,
  collectorId: string | null | undefined,
): Promise<{ collectorId: string; collectorName: string } | null> {
  const [c] = await db
    .select()
    .from(fundCollections)
    .where(
      and(
        eq(fundCollections.id, collectionId),
        eq(fundCollections.tenantId, tenantId),
        eq(fundCollections.isDeleted, false),
      ),
    )
    .limit(1);
  if (!c) return null;
  if (!c.acceptCash) return null;
  if (!collectorId) {
    throw new AppError(
      400,
      "collector_required",
      "Pick who received the cash for this collection",
    );
  }
  const [collector] = await db
    .select()
    .from(fundCollectionCollectors)
    .where(
      and(
        eq(fundCollectionCollectors.id, collectorId),
        eq(fundCollectionCollectors.collectionId, collectionId),
        eq(fundCollectionCollectors.tenantId, tenantId),
        eq(fundCollectionCollectors.isDeleted, false),
      ),
    )
    .limit(1);
  if (!collector) {
    throw new AppError(400, "collector_invalid", "Collector is not on this collection");
  }
  return { collectorId: collector.id, collectorName: collector.name };
}

export async function addReduction(
  tenantId: string,
  actorUserId: string,
  input: {
    fy: number;
    kind: FundReductionKind;
    title?: string | null;
    amountPaise: number;
    spentOn: string;
    note?: string | null;
    collectionId?: string | null;
    payeeUserId?: string | null;
    payeeName?: string | null;
  },
) {
  const title =
    input.kind === "other"
      ? (input.title?.trim() ?? "")
      : input.title?.trim() || defaultTitleForKind(input.kind);
  if (input.kind === "other" && !title) {
    throw new AppError(400, "title_required", "Title is required for Other reductions");
  }
  if (input.collectionId) {
    const [c] = await db
      .select()
      .from(fundCollections)
      .where(
        and(
          eq(fundCollections.id, input.collectionId),
          eq(fundCollections.tenantId, tenantId),
          eq(fundCollections.isDeleted, false),
        ),
      )
      .limit(1);
    if (!c) throw new AppError(404, "not_found", "Collection not found");
  }
  let payeeName = input.payeeName?.trim() || null;
  if (input.payeeUserId) {
    const [u] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, input.payeeUserId), eq(users.isDeleted, false)))
      .limit(1);
    if (!u) throw new AppError(404, "not_found", "Payee not found");
    payeeName = payeeName || u.name || u.email || u.phone || "Team member";
  }
  const id = crypto.randomUUID();
  await db.insert(fundReductions).values({
    id,
    tenantId,
    fyStartYear: input.fy,
    collectionId: input.collectionId ?? null,
    kind: input.kind,
    title,
    amountPaise: input.amountPaise,
    spentOn: input.spentOn,
    note: input.note?.trim() || null,
    payeeUserId: input.payeeUserId ?? null,
    payeeName,
    createdBy: actorUserId,
    updatedBy: actorUserId,
  });
  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_REDUCTION_RECORDED,
    entityType: "fund_reduction",
    entityId: id,
    message: `Recorded reduction ${title}`,
    meta: { kind: input.kind, amountPaise: input.amountPaise },
  });
  return toReductionDto(
    (
      await db
        .select()
        .from(fundReductions)
        .where(eq(fundReductions.id, id))
        .limit(1)
    )[0]!,
    null,
  );
}

export async function voidReduction(
  tenantId: string,
  actorUserId: string,
  reductionId: string,
) {
  const [row] = await db
    .select()
    .from(fundReductions)
    .where(
      and(
        eq(fundReductions.id, reductionId),
        eq(fundReductions.tenantId, tenantId),
        eq(fundReductions.isDeleted, false),
      ),
    )
    .limit(1);
  if (!row) throw new AppError(404, "not_found", "Reduction not found");
  await db
    .update(fundReductions)
    .set({ isDeleted: true, updatedBy: actorUserId })
    .where(eq(fundReductions.id, reductionId));
  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_REDUCTION_VOIDED,
    entityType: "fund_reduction",
    entityId: reductionId,
    message: `Voided reduction ${row.title}`,
  });
  return { ok: true as const };
}

export async function listMyReductions(
  tenantId: string,
  userId: string,
  fy: number,
): Promise<FundReductionDto[]> {
  const rows = await db
    .select()
    .from(fundReductions)
    .where(
      and(
        eq(fundReductions.tenantId, tenantId),
        eq(fundReductions.fyStartYear, fy),
        eq(fundReductions.payeeUserId, userId),
        eq(fundReductions.isDeleted, false),
      ),
    )
    .orderBy(desc(fundReductions.spentOn));
  return rows.map((r) => toReductionDto(r, null));
}

export async function setOpeningBalance(
  tenantId: string,
  actorUserId: string,
  fy: number,
  openingBalancePaise: number,
) {
  const [existing] = await db
    .select()
    .from(fundYears)
    .where(
      and(
        eq(fundYears.tenantId, tenantId),
        eq(fundYears.fyStartYear, fy),
        eq(fundYears.isDeleted, false),
      ),
    )
    .limit(1);
  if (existing) {
    await db
      .update(fundYears)
      .set({ openingBalancePaise, updatedBy: actorUserId })
      .where(eq(fundYears.id, existing.id));
  } else {
    await db.insert(fundYears).values({
      id: crypto.randomUUID(),
      tenantId,
      fyStartYear: fy,
      openingBalancePaise,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
  }
  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_OPENING_BALANCE_SET,
    entityType: "fund_year",
    entityId: String(fy),
    message: `Set opening balance for ${fyLabel(fy)}`,
    meta: { openingBalancePaise },
  });
  return { fy, openingBalancePaise };
}

function escapeCsv(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export async function buildImportTemplateCsv(
  tenantId: string,
  fy: number,
): Promise<string> {
  const header =
    "fy,rowType,wing,flatNumber,residentName,phone,kind,title,amountRupees,date,note,payeeName";
  const lines: string[] = [header];

  const flatRows = await db
    .select({
      flatId: flats.id,
      flatNumber: flats.number,
      wingName: wings.name,
    })
    .from(flats)
    .leftJoin(wings, eq(wings.id, flats.wingId))
    .where(and(eq(flats.tenantId, tenantId), eq(flats.isDeleted, false)))
    .orderBy(flats.number);

  for (const f of flatRows) {
    const occupants = await listFlatOccupants(tenantId, f.flatId);
    const owner = occupants.find((o) => o.residentType === "owner");
    lines.push(
      [
        fy,
        "collection",
        escapeCsv(f.wingName ?? ""),
        escapeCsv(f.flatNumber),
        escapeCsv(owner?.name ?? ""),
        escapeCsv(owner?.phone ?? ""),
        "",
        "",
        "",
        "",
        "",
        "",
      ].join(","),
    );
  }

  const collections = await loadCollections(tenantId, fy);
  const titleById = new Map(collections.map((c) => [c.id, c.title]));
  for (const c of collections) {
    const rows = await loadBillsWithPayments(tenantId, {
      fy,
      collectionId: c.id,
    });
    for (const row of rows) {
      const success = row.payments.find((p) => p.status === "success");
      if (!success) continue;
      const occupants = await listFlatOccupants(tenantId, row.bill.flatId);
      const owner = occupants.find((o) => o.residentType === "owner");
      lines.push(
        [
          fy,
          "collection",
          escapeCsv(row.wingName ?? ""),
          escapeCsv(row.flatNumber),
          escapeCsv(owner?.name ?? ""),
          escapeCsv(owner?.phone ?? ""),
          "",
          escapeCsv(c.title),
          (success.amountPaise / 100).toFixed(2),
          success.createdAt.slice(0, 10),
          "",
          "",
        ].join(","),
      );
    }
  }

  const reductions = (await loadReductions(tenantId, fy)).filter((r) =>
    dateInFy(r.spentOn, fy),
  );
  for (const r of reductions) {
    lines.push(
      [
        fy,
        "reduction",
        "",
        "",
        "",
        "",
        escapeCsv(r.kind),
        escapeCsv(r.title),
        (r.amountPaise / 100).toFixed(2),
        r.spentOn,
        escapeCsv(r.note ?? ""),
        escapeCsv(r.payeeName ?? ""),
      ].join(","),
    );
  }

  void titleById;
  return `${lines.join("\n")}\n`;
}

const KIND_ALIASES: Record<string, FundReductionKind> = {
  security: "security",
  securitypay: "security",
  team_payment: "team_payment",
  teampayment: "team_payment",
  amc: "amc",
  annualamc: "amc",
  mandir_puja: "mandir_puja",
  mandirpuja: "mandir_puja",
  pujari_salary: "pujari_salary",
  pujarisalary: "pujari_salary",
  other: "other",
};

function parseAmountRupees(raw: string): number | null {
  const t = raw.trim().replace(/,/g, "");
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

export async function importFundRows(
  tenantId: string,
  actorUserId: string,
  rows: FundImportRowDto[],
): Promise<FundImportResultDto> {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors: Array<{ row: number; message: string }> = [];

  const flatRows = await db
    .select({
      id: flats.id,
      number: flats.number,
      wingName: wings.name,
    })
    .from(flats)
    .leftJoin(wings, eq(wings.id, flats.wingId))
    .where(and(eq(flats.tenantId, tenantId), eq(flats.isDeleted, false)));

  const flatKey = (wing: string, number: string) =>
    `${wing.trim().toLowerCase()}|${number.trim().toLowerCase()}`;
  const flatByKey = new Map(
    flatRows.map((f) => [flatKey(f.wingName ?? "", f.number), f]),
  );

  async function ensureCollection(fy: number, title: string) {
    const [existing] = await db
      .select()
      .from(fundCollections)
      .where(
        and(
          eq(fundCollections.tenantId, tenantId),
          eq(fundCollections.fyStartYear, fy),
          eq(fundCollections.title, title),
          eq(fundCollections.isDeleted, false),
        ),
      )
      .limit(1);
    if (existing) return existing;
    const id = crypto.randomUUID();
    await db.insert(fundCollections).values({
      id,
      tenantId,
      fyStartYear: fy,
      title,
      notes: null,
      perFlatPaise: null,
      targetPaise: null,
      status: "open",
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
    const [row] = await db
      .select()
      .from(fundCollections)
      .where(eq(fundCollections.id, id))
      .limit(1);
    return row!;
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const rowNum = i + 2; // header is 1
    const amountPaise = parseAmountRupees(row.amountRupees);
    if (amountPaise == null) {
      skipped += 1;
      continue;
    }
    const date = row.date.trim() || `${row.fy}-04-01`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      errors.push({ row: rowNum, message: "Invalid date (use YYYY-MM-DD)" });
      continue;
    }
    const importKey = makeImportKey({
      fy: row.fy,
      rowType: row.rowType,
      wing: row.wing,
      flatNumber: row.flatNumber,
      kind: row.kind,
      title: row.title,
      date,
    });

    if (row.rowType === "collection") {
      const title = row.title.trim() || "Imported collection";
      const flat = flatByKey.get(flatKey(row.wing, row.flatNumber));
      if (!flat) {
        errors.push({
          row: rowNum,
          message: `Unknown flat ${row.wing} ${row.flatNumber}`.trim(),
        });
        continue;
      }
      const collection = await ensureCollection(row.fy, title);
      const [existingPay] = await db
        .select()
        .from(payments)
        .where(
          and(
            eq(payments.tenantId, tenantId),
            eq(payments.importKey, importKey),
            eq(payments.isDeleted, false),
          ),
        )
        .limit(1);

      if (existingPay) {
        await db
          .update(payments)
          .set({
            amountPaise,
            status: "success",
            updatedBy: actorUserId,
          })
          .where(eq(payments.id, existingPay.id));
        if (existingPay.billId) {
          await db
            .update(bills)
            .set({
              amountPaise,
              status: "paid",
              updatedBy: actorUserId,
            })
            .where(eq(bills.id, existingPay.billId));
        }
        updated += 1;
        continue;
      }

      let billId: string | null = null;
      const [existingBill] = await db
        .select()
        .from(bills)
        .where(
          and(
            eq(bills.tenantId, tenantId),
            eq(bills.collectionId, collection.id),
            eq(bills.flatId, flat.id),
            eq(bills.isDeleted, false),
          ),
        )
        .limit(1);
      if (existingBill) {
        billId = existingBill.id;
        await db
          .update(bills)
          .set({
            amountPaise,
            status: "paid",
            updatedBy: actorUserId,
          })
          .where(eq(bills.id, billId));
      } else {
        billId = crypto.randomUUID();
        await db.insert(bills).values({
          id: billId,
          tenantId,
          flatId: flat.id,
          collectionId: collection.id,
          periodYm: `${row.fy}-04`,
          amountPaise,
          status: "paid",
          notes: "Imported",
          createdBy: actorUserId,
          updatedBy: actorUserId,
        });
      }
      await db.insert(payments).values({
        id: crypto.randomUUID(),
        tenantId,
        billId,
        flatId: flat.id,
        amountPaise,
        method: "cash",
        status: "success",
        receiptNumber: generateReceiptNumber(),
        importKey,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      });
      created += 1;
      continue;
    }

    // reduction
    const kindKey = row.kind.trim().toLowerCase().replace(/\s+/g, "");
    const kind = KIND_ALIASES[kindKey] ?? KIND_ALIASES[row.kind.trim().toLowerCase()];
    if (!kind) {
      errors.push({ row: rowNum, message: `Unknown reduction kind ${row.kind}` });
      continue;
    }
    const title =
      kind === "other"
        ? row.title.trim()
        : row.title.trim() || defaultTitleForKind(kind);
    if (kind === "other" && !title) {
      errors.push({ row: rowNum, message: "Title required for Other" });
      continue;
    }

    const [existing] = await db
      .select()
      .from(fundReductions)
      .where(
        and(
          eq(fundReductions.tenantId, tenantId),
          eq(fundReductions.importKey, importKey),
          eq(fundReductions.isDeleted, false),
        ),
      )
      .limit(1);
    if (existing) {
      await db
        .update(fundReductions)
        .set({
          amountPaise,
          title,
          kind,
          spentOn: date,
          note: row.note.trim() || null,
          payeeName: row.payeeName.trim() || null,
          updatedBy: actorUserId,
        })
        .where(eq(fundReductions.id, existing.id));
      updated += 1;
      continue;
    }
    await db.insert(fundReductions).values({
      id: crypto.randomUUID(),
      tenantId,
      fyStartYear: row.fy,
      collectionId: null,
      kind,
      title,
      amountPaise,
      spentOn: date,
      note: row.note.trim() || null,
      payeeUserId: null,
      payeeName: row.payeeName.trim() || null,
      importKey,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
    created += 1;
  }

  await recordAudit({
    tenantId,
    actorUserId,
    action: ActivityType.FUND_IMPORTED,
    entityType: "fund_year",
    entityId: String(rows[0]?.fy ?? ""),
    message: `Imported fund sheet (${created} created, ${updated} updated)`,
    meta: { created, updated, skipped, errorCount: errors.length },
  });

  return { created, updated, skipped, errors };
}
