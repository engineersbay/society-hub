import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createApp } from "./app";
import { db } from "./db/client";
import {
  buildings,
  flats,
  residentVehicles,
  residents,
  societies,
  userRoles,
  users,
  wings,
} from "./db/schema";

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
  expect(verify.ok).toBe(true);
  return (await verify.json()) as {
    user: { id: string; role: string };
    tokens: { accessToken: string };
  };
}

type CheckBody = {
  registered: boolean;
  entry: "allowed" | "denied";
  matches: Array<{
    kind: string;
    registrationNumber: string;
    ownerPhone?: string;
    flatNumber?: string;
  }>;
};

describe("vehicle entry", () => {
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

  test("owner can register five vehicles and security-level staff sees contact", async () => {
    const resident = await otpLogin("8888888888");
    const admin = await otpLogin("9999999999");
    const plates = ["MH12E0001", "MH12E0002", "MH12E0003", "MH12E0004", "MH12E0005"];
    const saved = await fetch(`${base}/v1/profile`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${resident.tokens.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        vehicles: plates.map((registrationNumber) => ({
          kind: "four_wheeler",
          registrationNumber,
          parkingPurchased: false,
        })),
      }),
    });
    expect(saved.status).toBe(200);
    const savedBody = (await saved.json()) as {
      pendingChangeRequest: { id: string } | null;
    };
    expect(savedBody.pendingChangeRequest?.id).toBeTruthy();
    const approved = await fetch(
      `${base}/v1/admin/profile-change-requests/${savedBody.pendingChangeRequest!.id}/approve`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${admin.tokens.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );
    expect(approved.status).toBe(200);

    const ownerCheck = await fetch(
      `${base}/v1/vehicles/check?q=${encodeURIComponent("mh 12-e 0001")}`,
      { headers: { Authorization: `Bearer ${resident.tokens.accessToken}` } },
    );
    expect(ownerCheck.status).toBe(200);
    const ownerBody = (await ownerCheck.json()) as CheckBody;
    expect(ownerBody).toMatchObject({ registered: true, entry: "allowed" });
    expect(ownerBody.matches[0]?.ownerPhone).toBeUndefined();
    expect(ownerBody.matches[0]?.flatNumber).toBeUndefined();

    const staffCheck = await fetch(`${base}/v1/vehicles/check?q=MH12E0005`, {
      headers: { Authorization: `Bearer ${admin.tokens.accessToken}` },
    });
    expect(staffCheck.status).toBe(200);
    const staffBody = (await staffCheck.json()) as CheckBody;
    expect(staffBody.entry).toBe("allowed");
    expect(staffBody.matches[0]?.ownerPhone).toBe("8888888888");
    expect(staffBody.matches[0]?.flatNumber).toBeTruthy();

    const unknown = await fetch(`${base}/v1/vehicles/check?q=ZZ99NOTREG`, {
      headers: { Authorization: `Bearer ${resident.tokens.accessToken}` },
    });
    expect(unknown.status).toBe(200);
    const unknownBody = (await unknown.json()) as CheckBody;
    expect(unknownBody).toEqual({ registered: false, entry: "denied", matches: [] });
  });

  test("a plate registered in another society is not allowed", async () => {
    const resident = await otpLogin("8888888888");
    const tenantId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const buildingId = crypto.randomUUID();
    const wingId = crypto.randomUUID();
    const flatId = crypto.randomUUID();
    await db.insert(societies).values({ id: tenantId, name: "Other Heights" });
    await db.insert(buildings).values({ id: buildingId, tenantId, name: "Tower" });
    await db.insert(wings).values({
      id: wingId,
      tenantId,
      buildingId,
      name: "B",
    });
    await db.insert(flats).values({
      id: flatId,
      tenantId,
      wingId,
      number: `X${Date.now().toString().slice(-6)}`,
    });
    await db.insert(users).values({
      id: userId,
      phone: `7${String(Date.now()).slice(-9)}`,
      name: "Other Owner",
    });
    await db.insert(userRoles).values({
      id: crypto.randomUUID(),
      tenantId,
      userId,
      role: "resident",
    });
    await db.insert(residents).values({
      id: crypto.randomUUID(),
      tenantId,
      userId,
      flatId,
      isOwner: true,
      residentType: "owner",
      isPrimary: true,
      status: "active",
      verificationStatus: "approved",
      activeKey: "Y",
    });
    await db.insert(residentVehicles).values({
      id: crypto.randomUUID(),
      tenantId,
      userId,
      kind: "four_wheeler",
      registrationNumber: "MH99OTHER1",
      parkingPurchased: false,
      sortOrder: 0,
    });

    const res = await fetch(`${base}/v1/vehicles/check?q=MH99OTHER1`, {
      headers: { Authorization: `Bearer ${resident.tokens.accessToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as CheckBody;
    expect(body).toEqual({ registered: false, entry: "denied", matches: [] });
  });

  test("anonymous check is rejected", async () => {
    const res = await fetch(`${base}/v1/vehicles/check?q=MH12E0001`);
    expect(res.status).toBe(401);
  });

  test("a number shorter than 4 characters is rejected", async () => {
    const resident = await otpLogin("8888888888");
    const res = await fetch(`${base}/v1/vehicles/check?q=A1`, {
      headers: { Authorization: `Bearer ${resident.tokens.accessToken}` },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("invalid_plate");
  });
});
