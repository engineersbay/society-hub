import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Paginated, ProfileChangeRequestDto, ResidentProfileDto } from "@society-hub/types";
import { createApp } from "./app";

type Session = {
  tokens: { accessToken: string };
};

let base = "http://127.0.0.1";
let server: ReturnType<ReturnType<typeof createApp>["listen"]> | null = null;

async function otpLogin(phone: string): Promise<Session> {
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
  return (await verify.json()) as Session;
}

describe("profile change requests", () => {
  beforeAll(async () => {
    if (process.env.API_URL) {
      base = process.env.API_URL;
    } else {
      const app = createApp().listen(0);
      server = app;
      const port = app.server?.port;
      if (!port) throw new Error("Failed to bind in-process API");
      base = `http://127.0.0.1:${port}`;
    }
  });

  afterAll(() => {
    server?.stop(true);
    server = null;
  });

  test("resident registry edit stays pending until staff approve", async () => {
    const resident = await otpLogin("8888888888");
    const admin = await otpLogin("9999999999");
    const rAuth = { Authorization: `Bearer ${resident.tokens.accessToken}` };
    const aAuth = { Authorization: `Bearer ${admin.tokens.accessToken}` };

    const before = (await (
      await fetch(`${base}/v1/profile`, { headers: rAuth })
    ).json()) as ResidentProfileDto;
    const previousName = before.name;
    const marker = `Pending Aai ${Date.now()}`;
    const pendingName = `Pending Name ${Date.now()}`;

    const patched = await fetch(`${base}/v1/profile`, {
      method: "PATCH",
      headers: { ...rAuth, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: pendingName,
        emergencyContactName: marker,
        emergencyContactPhone: "9800099999",
      }),
    });
    expect(patched.status).toBe(200);
    const body = (await patched.json()) as ResidentProfileDto;
    expect(body.name).toBe(previousName);
    expect(body.emergencyContactName).not.toBe(marker);
    expect(body.pendingChangeRequest?.status).toBe("pending");
    expect(body.pendingChangeRequest?.proposed).toMatchObject({
      name: pendingName,
      emergencyContactName: marker,
    });

    const listed = await fetch(
      `${base}/v1/admin/profile-change-requests?status=pending`,
      { headers: aAuth },
    );
    expect(listed.status).toBe(200);
    const page = (await listed.json()) as Paginated<ProfileChangeRequestDto>;
    const mine = page.items.find((i) => i.id === body.pendingChangeRequest!.id);
    expect(mine).toBeTruthy();

    const approved = await fetch(
      `${base}/v1/admin/profile-change-requests/${body.pendingChangeRequest!.id}/approve`,
      {
        method: "POST",
        headers: { ...aAuth, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    expect(approved.status).toBe(200);

    const after = (await (
      await fetch(`${base}/v1/profile`, { headers: rAuth })
    ).json()) as ResidentProfileDto;
    expect(after.name).toBe(pendingName);
    expect(after.emergencyContactName).toBe(marker);
    expect(after.pendingChangeRequest).toBeNull();
  });

  test("staff reject leaves live profile unchanged", async () => {
    const resident = await otpLogin("8888888888");
    const admin = await otpLogin("9999999999");
    const rAuth = { Authorization: `Bearer ${resident.tokens.accessToken}` };
    const aAuth = { Authorization: `Bearer ${admin.tokens.accessToken}` };

    const before = (await (
      await fetch(`${base}/v1/profile`, { headers: rAuth })
    ).json()) as ResidentProfileDto;

    const patched = await fetch(`${base}/v1/profile`, {
      method: "PATCH",
      headers: { ...rAuth, "Content-Type": "application/json" },
      body: JSON.stringify({ emergencyContactName: "Should Not Stick" }),
    });
    expect(patched.status).toBe(200);
    const body = (await patched.json()) as ResidentProfileDto;
    expect(body.pendingChangeRequest?.id).toBeTruthy();

    const rejected = await fetch(
      `${base}/v1/admin/profile-change-requests/${body.pendingChangeRequest!.id}/reject`,
      {
        method: "POST",
        headers: { ...aAuth, "Content-Type": "application/json" },
        body: JSON.stringify({ note: "Please verify with office" }),
      },
    );
    expect(rejected.status).toBe(200);

    const after = (await (
      await fetch(`${base}/v1/profile`, { headers: rAuth })
    ).json()) as ResidentProfileDto;
    expect(after.emergencyContactName).toBe(before.emergencyContactName);
    expect(after.pendingChangeRequest).toBeNull();
  });

  test("communication preferences still apply immediately", async () => {
    const resident = await otpLogin("8888888888");
    const rAuth = { Authorization: `Bearer ${resident.tokens.accessToken}` };
    const patched = await fetch(`${base}/v1/profile`, {
      method: "PATCH",
      headers: { ...rAuth, "Content-Type": "application/json" },
      body: JSON.stringify({
        communicationPreferences: { whatsapp: true, email: false },
      }),
    });
    expect(patched.status).toBe(200);
    const body = (await patched.json()) as ResidentProfileDto;
    expect(body.communicationPreferences.whatsapp).toBe(true);
    expect(body.communicationPreferences.email).toBe(false);
    expect(body.pendingChangeRequest).toBeNull();
  });
});
