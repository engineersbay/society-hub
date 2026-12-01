import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type {
  FundCollectionDetailDto,
  FundImportResultDto,
  FundReportDto,
  FundSummaryDto,
  FlatDto,
  DashboardStatsDto,
} from "@society-hub/types";
import { createApp } from "./app";
import { db } from "./db/client";
import { fundCollections, societies, userRoles, users } from "./db/schema";
import { and, eq } from "drizzle-orm";
import { currentFyStartYear } from "./modules/funds/fy";

let base = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]> | null = null;

async function otpLogin(phone: string) {
  await fetch(`${base}/v1/auth/otp/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone }),
  });
  const verify = await fetch(`${base}/v1/auth/otp/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, code: "123456" }),
  });
  expect(verify.status).toBe(200);
  return (await verify.json()) as {
    user: { id: string; role: string; tenantId: string; flatId: string | null };
    tokens: { accessToken: string };
  };
}

describe("society funds", () => {
  beforeAll(() => {
    if (process.env.API_URL) {
      base = process.env.API_URL;
      return;
    }
    const app = createApp().listen(0);
    server = app;
    const port = app.server?.port;
    if (!port) throw new Error("Failed to bind in-process API");
    base = `http://127.0.0.1:${port}`;
  });

  afterAll(() => {
    server?.stop(true);
    server = null;
  });

  test("collection issue, proof awaiting, approve counts; other reduction; CSV; RBAC", async () => {
    const admin = await otpLogin("9999999999");
    const resident = await otpLogin("8888888888");
    const aAuth = {
      Authorization: `Bearer ${admin.tokens.accessToken}`,
      "Content-Type": "application/json",
    };
    const rAuth = {
      Authorization: `Bearer ${resident.tokens.accessToken}`,
      "Content-Type": "application/json",
    };
    const fy = currentFyStartYear();
    const title = `Sports ${Date.now()}`;

    const created = await fetch(`${base}/v1/funds/collections`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        fy,
        title,
        perFlatPaise: 10000,
        notes: "Test sports",
      }),
    });
    expect(created.status).toBe(200);
    const collection = (await created.json()) as FundCollectionDetailDto;
    expect(collection.title).toBe(title);
    expect(collection.status).toBe("open");

    const flatsRes = await fetch(`${base}/v1/admin/flats`, {
      headers: aAuth,
    });
    expect(flatsRes.status).toBe(200);
    const flatList = (await flatsRes.json()) as FlatDto[];
    expect(flatList.length).toBeGreaterThan(0);
    const flatId = flatList[0]!.id;

    const issued = await fetch(`${base}/v1/funds/collections/${collection.id}/issue`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({ flatIds: [flatId] }),
    });
    expect(issued.status).toBe(200);
    expect(await issued.json()).toMatchObject({ created: 1, skipped: 0 });

    const issuedAgain = await fetch(
      `${base}/v1/funds/collections/${collection.id}/issue`,
      {
        method: "POST",
        headers: aAuth,
        body: JSON.stringify({ flatIds: [flatId] }),
      },
    );
    expect(issuedAgain.status).toBe(200);
    expect(await issuedAgain.json()).toMatchObject({ created: 0, skipped: 1 });

    const detailBefore = (await (
      await fetch(`${base}/v1/funds/collections/${collection.id}`, {
        headers: aAuth,
      })
    ).json()) as FundCollectionDetailDto;
    const charge = detailBefore.charges.find((c) => c.flatId === flatId);
    expect(charge).toBeTruthy();
    expect(charge!.status).toBe("unpaid");

    // Staff office payment → received immediately
    const recorded = await fetch(`${base}/v1/payments`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        billId: charge!.billId,
        flatId,
        amountPaise: 10000,
        method: "cash",
      }),
    });
    expect(recorded.status).toBe(200);

    const summary = (await (
      await fetch(`${base}/v1/funds/summary?fy=${fy}`, { headers: aAuth })
    ).json()) as FundSummaryDto;
    expect(summary.collections.some((c) => c.id === collection.id)).toBe(true);
    const card = summary.collections.find((c) => c.id === collection.id)!;
    expect(card.collectedPaise).toBeGreaterThanOrEqual(10000);

    // Other reduction
    const reduction = await fetch(`${base}/v1/funds/reductions`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        fy,
        kind: "other",
        title: "Tube light",
        amountPaise: 25000,
        spentOn: `${fy}-05-10`,
      }),
    });
    expect(reduction.status).toBe(200);
    const redBody = (await reduction.json()) as { title: string; kind: string };
    expect(redBody).toMatchObject({ title: "Tube light", kind: "other" });

    const afterRed = (await (
      await fetch(`${base}/v1/funds/summary?fy=${fy}`, { headers: aAuth })
    ).json()) as FundSummaryDto;
    expect(
      afterRed.reductionsByKind.some(
        (r) => r.label === "Tube light" && r.amountPaise >= 25000,
      ),
    ).toBe(true);

    // Resident cannot start collection
    const residentCreate = await fetch(`${base}/v1/funds/collections`, {
      method: "POST",
      headers: rAuth,
      body: JSON.stringify({ fy, title: "Nope", perFlatPaise: 100 }),
    });
    expect(residentCreate.status).toBe(403);

    // Resident report has same totals, no flat appendix
    const residentReport = (await (
      await fetch(`${base}/v1/funds/report?fy=${fy}`, { headers: rAuth })
    ).json()) as FundReportDto;
    expect(residentReport.closingBalancePaise).toBe(afterRed.closingBalancePaise);
    expect(residentReport.flatAppendix).toBeNull();

    const staffReport = (await (
      await fetch(`${base}/v1/funds/report?fy=${fy}`, { headers: aAuth })
    ).json()) as FundReportDto;
    expect(staffReport.flatAppendix).not.toBeNull();

    // CSV template + import reduction
    const template = await fetch(`${base}/v1/funds/import/template?fy=${fy}`, {
      headers: aAuth,
    });
    expect(template.status).toBe(200);
    const csv = await template.text();
    expect(csv).toContain("residentName");
    expect(csv).toContain("flatNumber");

    const amcTitle = `Lift AMC ${Date.now()}`;
    const amcDate = `${fy}-07-15`;
    const importRes = await fetch(`${base}/v1/funds/import`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        rows: [
          {
            fy,
            rowType: "reduction",
            wing: "",
            flatNumber: "",
            residentName: "",
            phone: "",
            kind: "amc",
            title: amcTitle,
            amountRupees: "1500",
            date: amcDate,
            note: "",
            payeeName: "",
          },
        ],
      }),
    });
    expect(importRes.status).toBe(200);
    const importBody = (await importRes.json()) as FundImportResultDto;
    expect(importBody.created).toBe(1);

    const importAgain = await fetch(`${base}/v1/funds/import`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        rows: [
          {
            fy,
            rowType: "reduction",
            wing: "",
            flatNumber: "",
            residentName: "",
            phone: "",
            kind: "amc",
            title: amcTitle,
            amountRupees: "1800",
            date: amcDate,
            note: "",
            payeeName: "",
          },
        ],
      }),
    });
    expect(importAgain.status).toBe(200);
    expect(((await importAgain.json()) as FundImportResultDto).updated).toBe(1);

    // Dashboard includes fund fields
    const stats = (await (
      await fetch(`${base}/v1/dashboard/stats`, { headers: aAuth })
    ).json()) as DashboardStatsDto;
    expect(typeof stats.fundClosingBalancePaise).toBe("number");
    expect(stats.fundFyLabel).toContain("FY");

    // Cross-tenant collection → 404
    const otherTenant = crypto.randomUUID();
    await db.insert(societies).values({
      id: otherTenant,
      name: `Other Fund Soc ${Date.now()}`,
    });
    const otherCollection = crypto.randomUUID();
    await db.insert(fundCollections).values({
      id: otherCollection,
      tenantId: otherTenant,
      fyStartYear: fy,
      title: "Foreign",
      status: "open",
    });
    const cross = await fetch(`${base}/v1/funds/collections/${otherCollection}`, {
      headers: aAuth,
    });
    expect(cross.status).toBe(404);

    await db
      .update(fundCollections)
      .set({ isDeleted: true })
      .where(eq(fundCollections.id, otherCollection));
    await db
      .update(societies)
      .set({ isDeleted: true })
      .where(eq(societies.id, otherTenant));
  });

  test("security cannot record reductions; payee sees mine list", async () => {
    const admin = await otpLogin("9999999999");
    const aAuth = {
      Authorization: `Bearer ${admin.tokens.accessToken}`,
      "Content-Type": "application/json",
    };
    const fy = currentFyStartYear();

    // Ensure a security user exists in the same tenant
    const securityPhone = "9777777777";
    let securityUserId: string;
    const [existing] = await db
      .select()
      .from(users)
      .where(and(eq(users.phone, securityPhone), eq(users.isDeleted, false)))
      .limit(1);
    if (existing) {
      securityUserId = existing.id;
    } else {
      securityUserId = crypto.randomUUID();
      await db.insert(users).values({
        id: securityUserId,
        phone: securityPhone,
        name: "Gate Guard",
      });
    }
    const [role] = await db
      .select()
      .from(userRoles)
      .where(
        and(
          eq(userRoles.userId, securityUserId),
          eq(userRoles.tenantId, admin.user.tenantId),
          eq(userRoles.role, "security"),
          eq(userRoles.isDeleted, false),
        ),
      )
      .limit(1);
    if (!role) {
      await db.insert(userRoles).values({
        id: crypto.randomUUID(),
        userId: securityUserId,
        tenantId: admin.user.tenantId,
        role: "security",
      });
    }

    const recorded = await fetch(`${base}/v1/funds/reductions`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        fy,
        kind: "security",
        amountPaise: 50000,
        spentOn: `${fy}-06-01`,
        payeeUserId: securityUserId,
        payeeName: "Gate Guard",
      }),
    });
    expect(recorded.status).toBe(200);

    const security = await otpLogin(securityPhone);
    const sAuth = {
      Authorization: `Bearer ${security.tokens.accessToken}`,
      "Content-Type": "application/json",
    };
    const mine = await fetch(`${base}/v1/funds/reductions/mine?fy=${fy}`, {
      headers: sAuth,
    });
    expect(mine.status).toBe(200);
    const mineBody = (await mine.json()) as Array<{ payeeUserId: string | null }>;
    expect(mineBody.some((r) => r.payeeUserId === securityUserId)).toBe(true);

    const denied = await fetch(`${base}/v1/funds/reductions`, {
      method: "POST",
      headers: sAuth,
      body: JSON.stringify({
        fy,
        kind: "other",
        title: "Should fail",
        amountPaise: 100,
        spentOn: `${fy}-06-02`,
      }),
    });
    expect(denied.status).toBe(403);
  });

  test("offline proof blocked when both offline methods are off", async () => {
    const admin = await otpLogin("9999999999");
    const resident = await otpLogin("8888888888");
    const aAuth = {
      Authorization: `Bearer ${admin.tokens.accessToken}`,
      "Content-Type": "application/json",
    };

    try {
      await fetch(`${base}/v1/payments/account`, {
        method: "PATCH",
        headers: aAuth,
        body: JSON.stringify({
          acceptOfflineUpi: false,
          acceptBankTransfer: false,
          acceptOnline: true,
        }),
      });

      const bills = await fetch(`${base}/v1/bills/mine`, {
        headers: { Authorization: `Bearer ${resident.tokens.accessToken}` },
      });
      const billList = (await bills.json()) as Array<{ id: string; status: string }>;
      const unpaid = billList.find((b) => b.status === "issued");
      if (unpaid) {
        const form = new FormData();
        form.append("billId", unpaid.id);
        form.append(
          "file",
          new File([new Uint8Array([1, 2, 3])], "x.png", { type: "image/png" }),
        );
        const proof = await fetch(`${base}/v1/payments/offline`, {
          method: "POST",
          headers: { Authorization: `Bearer ${resident.tokens.accessToken}` },
          body: form,
        });
        expect(proof.status).toBe(400);
        const body = (await proof.json()) as { code: string };
        expect(body.code).toBe("offline_disabled");
      }
    } finally {
      await fetch(`${base}/v1/payments/account`, {
        method: "PATCH",
        headers: aAuth,
        body: JSON.stringify({
          acceptOfflineUpi: true,
          acceptBankTransfer: true,
          acceptOnline: false,
        }),
      });
    }
  });

  test("edit and delete empty collection; block when bills exist", async () => {
    const admin = await otpLogin("9999999999");
    const aAuth = {
      Authorization: `Bearer ${admin.tokens.accessToken}`,
      "Content-Type": "application/json",
    };
    const fy = currentFyStartYear();
    const title = `Empty edit ${Date.now()}`;

    const created = await fetch(`${base}/v1/funds/collections`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        fy,
        title,
        perFlatPaise: 10000,
        acceptGpay: true,
        acceptCash: false,
      }),
    });
    expect(created.status).toBe(200);
    const collection = (await created.json()) as FundCollectionDetailDto;

    const summaryBefore = (await (
      await fetch(`${base}/v1/funds/summary?fy=${fy}`, { headers: aAuth })
    ).json()) as FundSummaryDto;
    const card = summaryBefore.collections.find((c) => c.id === collection.id)!;
    expect(card.hasEntries).toBe(false);

    const patched = await fetch(`${base}/v1/funds/collections/${collection.id}`, {
      method: "PATCH",
      headers: aAuth,
      body: JSON.stringify({
        title: `${title} renamed`,
        perFlatPaise: 20000,
        acceptGpay: true,
        acceptCash: false,
      }),
    });
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({
      title: `${title} renamed`,
      perFlatPaise: 20000,
    });

    const flatsRes = await fetch(`${base}/v1/admin/flats`, { headers: aAuth });
    const flatList = (await flatsRes.json()) as FlatDto[];
    const issued = await fetch(
      `${base}/v1/funds/collections/${collection.id}/issue`,
      {
        method: "POST",
        headers: aAuth,
        body: JSON.stringify({ flatIds: [flatList[0]!.id] }),
      },
    );
    expect(issued.status).toBe(200);

    const blocked = await fetch(
      `${base}/v1/funds/collections/${collection.id}`,
      {
        method: "PATCH",
        headers: aAuth,
        body: JSON.stringify({
          title: "Nope",
          acceptGpay: true,
          acceptCash: false,
        }),
      },
    );
    expect(blocked.status).toBe(400);
    expect(((await blocked.json()) as { code: string }).code).toBe(
      "collection_has_entries",
    );

    const empty = await fetch(`${base}/v1/funds/collections`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        fy,
        title: `To delete ${Date.now()}`,
        acceptGpay: true,
      }),
    });
    expect(empty.status).toBe(200);
    const emptyCollection = (await empty.json()) as FundCollectionDetailDto;
    const deleted = await fetch(
      `${base}/v1/funds/collections/${emptyCollection.id}`,
      { method: "DELETE", headers: aAuth },
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ ok: true });

    const gone = await fetch(
      `${base}/v1/funds/collections/${emptyCollection.id}`,
      { headers: aAuth },
    );
    expect(gone.status).toBe(404);

    const otherTenant = crypto.randomUUID();
    await db.insert(societies).values({
      id: otherTenant,
      name: `Other Edit Soc ${Date.now()}`,
    });
    const foreignId = crypto.randomUUID();
    await db.insert(fundCollections).values({
      id: foreignId,
      tenantId: otherTenant,
      fyStartYear: fy,
      title: "Foreign empty",
      status: "open",
    });
    const crossDel = await fetch(`${base}/v1/funds/collections/${foreignId}`, {
      method: "DELETE",
      headers: aAuth,
    });
    expect(crossDel.status).toBe(404);
    await db
      .update(fundCollections)
      .set({ isDeleted: true })
      .where(eq(fundCollections.id, foreignId));
    await db
      .update(societies)
      .set({ isDeleted: true })
      .where(eq(societies.id, otherTenant));
  });

  test("cash collectors, cash claim approve, donations, gpay off, cross-tenant", async () => {
    const admin = await otpLogin("9999999999");
    const resident = await otpLogin("8888888888");
    const aAuth = {
      Authorization: `Bearer ${admin.tokens.accessToken}`,
      "Content-Type": "application/json",
    };
    const rAuth = {
      Authorization: `Bearer ${resident.tokens.accessToken}`,
      "Content-Type": "application/json",
    };
    const fy = currentFyStartYear();
    const title = `Festival ${Date.now()}`;

    const badCash = await fetch(`${base}/v1/funds/collections`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        fy,
        title: `Bad cash ${Date.now()}`,
        perFlatPaise: 400000,
        acceptGpay: false,
        acceptCash: true,
        collectors: [],
      }),
    });
    expect(badCash.status).toBe(400);

    const created = await fetch(`${base}/v1/funds/collections`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({
        fy,
        title,
        perFlatPaise: 400000,
        acceptGpay: false,
        acceptCash: true,
        collectors: ["Ramesh", "Sita"],
      }),
    });
    expect(created.status).toBe(200);
    const collection = (await created.json()) as FundCollectionDetailDto;
    expect(collection.acceptGpay).toBe(false);
    expect(collection.acceptCash).toBe(true);
    expect(collection.collectors.map((c) => c.name)).toEqual(["Ramesh", "Sita"]);

    const residentFlatId = resident.user.flatId;
    expect(residentFlatId).toBeTruthy();

    const issued = await fetch(
      `${base}/v1/funds/collections/${collection.id}/issue`,
      {
        method: "POST",
        headers: aAuth,
        body: JSON.stringify({ flatIds: [residentFlatId] }),
      },
    );
    expect(issued.status).toBe(200);
    expect(await issued.json()).toMatchObject({ created: 1 });

    const detail = (await (
      await fetch(`${base}/v1/funds/collections/${collection.id}`, {
        headers: rAuth,
      })
    ).json()) as FundCollectionDetailDto;
    const charge = detail.charges[0];
    expect(charge).toBeTruthy();
    expect(charge!.status).toBe("unpaid");

    const form = new FormData();
    form.append("billId", charge!.billId);
    form.append(
      "file",
      new File([new Uint8Array([1, 2, 3])], "x.png", { type: "image/png" }),
    );
    const gpayOff = await fetch(`${base}/v1/payments/offline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${resident.tokens.accessToken}` },
      body: form,
    });
    expect(gpayOff.status).toBe(400);
    expect(((await gpayOff.json()) as { code: string }).code).toBe("gpay_disabled");

    const claim = await fetch(
      `${base}/v1/funds/collections/${collection.id}/cash-claims`,
      {
        method: "POST",
        headers: rAuth,
        body: JSON.stringify({ collectorId: collection.collectors[0]!.id }),
      },
    );
    expect(claim.status).toBe(200);
    const claimBody = (await claim.json()) as {
      status: string;
      method: string;
      collectorName: string | null;
      id: string;
    };
    expect(claimBody).toMatchObject({
      status: "pending",
      method: "cash",
      collectorName: "Ramesh",
    });

    const awaiting = (await (
      await fetch(`${base}/v1/funds/collections/${collection.id}`, {
        headers: aAuth,
      })
    ).json()) as FundCollectionDetailDto;
    const awaitingCharge = awaiting.charges.find((c) => c.flatId === residentFlatId)!;
    expect(awaitingCharge.status).toBe("awaiting");
    expect(awaitingCharge.paymentMethod).toBe("cash");
    expect(awaitingCharge.collectorName).toBe("Ramesh");
    expect(awaitingCharge.pendingPaymentId).toBe(claimBody.id);

    const ack = await fetch(`${base}/v1/payments/${claimBody.id}/acknowledge`, {
      method: "POST",
      headers: aAuth,
      body: JSON.stringify({}),
    });
    expect(ack.status).toBe(200);

    const afterAck = (await (
      await fetch(`${base}/v1/funds/collections/${collection.id}`, {
        headers: aAuth,
      })
    ).json()) as FundCollectionDetailDto;
    expect(afterAck.collectedPaise).toBeGreaterThanOrEqual(400000);
    expect(
      afterAck.charges.find((c) => c.flatId === residentFlatId)?.status,
    ).toBe("received");

    const flatsRes = await fetch(`${base}/v1/admin/flats`, { headers: aAuth });
    const flatList = (await flatsRes.json()) as FlatDto[];
    const donateFlat = flatList[0]!;
    const flatDonation = await fetch(
      `${base}/v1/funds/collections/${collection.id}/receipts`,
      {
        method: "POST",
        headers: aAuth,
        body: JSON.stringify({
          amountPaise: 500000,
          donorKind: "flat",
          flatId: donateFlat.id,
          receivedOn: `${fy}-06-01`,
        }),
      },
    );
    expect(flatDonation.status).toBe(200);
    const flatDonationBody = (await flatDonation.json()) as {
      donorKind: string;
      flatId: string | null;
      amountPaise: number;
    };
    expect(flatDonationBody).toMatchObject({
      donorKind: "flat",
      flatId: donateFlat.id,
      amountPaise: 500000,
    });

    const afterFlatDonation = (await (
      await fetch(`${base}/v1/funds/collections/${collection.id}`, {
        headers: aAuth,
      })
    ).json()) as FundCollectionDetailDto;
    expect(afterFlatDonation.donationsPaise).toBeGreaterThanOrEqual(500000);
    // Donation must not mark an unpaid flat's contribution bill as paid
    if (donateFlat.id !== residentFlatId) {
      const unpaidCharge = afterFlatDonation.charges.find(
        (c) => c.flatId === donateFlat.id,
      );
      if (unpaidCharge) expect(unpaidCharge.status).not.toBe("received");
    } else {
      // Resident flat was already received via cash claim — donation is extra
      expect(
        afterFlatDonation.charges.find((c) => c.flatId === residentFlatId)?.status,
      ).toBe("received");
      expect(afterFlatDonation.donationsPaise).toBeGreaterThanOrEqual(500000);
    }

    const externalBad = await fetch(
      `${base}/v1/funds/collections/${collection.id}/receipts`,
      {
        method: "POST",
        headers: aAuth,
        body: JSON.stringify({
          amountPaise: 100000,
          donorKind: "external",
          donorName: "Suresh Patil",
          receivedOn: `${fy}-06-02`,
        }),
      },
    );
    expect(externalBad.status).toBe(400);

    const externalOk = await fetch(
      `${base}/v1/funds/collections/${collection.id}/receipts`,
      {
        method: "POST",
        headers: aAuth,
        body: JSON.stringify({
          amountPaise: 2500000,
          donorKind: "external",
          donorName: "Suresh Patil",
          donorLabel: "Politician",
          receivedOn: `${fy}-06-02`,
        }),
      },
    );
    expect(externalOk.status).toBe(200);
    expect(await externalOk.json()).toMatchObject({
      donorKind: "external",
      donorName: "Suresh Patil",
      donorLabel: "Politician",
      amountPaise: 2500000,
    });

    const otherTenant = crypto.randomUUID();
    await db.insert(societies).values({
      id: otherTenant,
      name: `Other Cash Soc ${Date.now()}`,
    });
    const otherCollection = crypto.randomUUID();
    await db.insert(fundCollections).values({
      id: otherCollection,
      tenantId: otherTenant,
      fyStartYear: fy,
      title: "Foreign cash",
      status: "open",
      acceptCash: true,
      acceptGpay: false,
    });
    const crossClaim = await fetch(
      `${base}/v1/funds/collections/${otherCollection}/cash-claims`,
      {
        method: "POST",
        headers: rAuth,
        body: JSON.stringify({ collectorId: collection.collectors[0]!.id }),
      },
    );
    expect(crossClaim.status).toBe(404);

    const crossDonation = await fetch(
      `${base}/v1/funds/collections/${collection.id}/receipts`,
      {
        method: "POST",
        headers: aAuth,
        body: JSON.stringify({
          amountPaise: 1000,
          donorKind: "flat",
          flatId: crypto.randomUUID(),
          receivedOn: `${fy}-06-03`,
        }),
      },
    );
    expect(crossDonation.status).toBe(404);

    await db
      .update(fundCollections)
      .set({ isDeleted: true })
      .where(eq(fundCollections.id, otherCollection));
    await db
      .update(societies)
      .set({ isDeleted: true })
      .where(eq(societies.id, otherTenant));
  });
});
