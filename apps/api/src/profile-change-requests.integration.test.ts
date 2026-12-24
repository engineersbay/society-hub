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
    expect(mine!.proposed).toMatchObject({
      name: pendingName,
      emergencyContactName: marker,
      emergencyContactPhone: "9800099999",
    });
    expect(mine!.current).toMatchObject({
      name: previousName,
    });
    expect(mine!.current?.emergencyContactName).not.toBe(marker);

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

  test("date of birth change includes current snapshot for review", async () => {
    const resident = await otpLogin("8888888888");
    const admin = await otpLogin("9999999999");
    const rAuth = { Authorization: `Bearer ${resident.tokens.accessToken}` };
    const aAuth = { Authorization: `Bearer ${admin.tokens.accessToken}` };

    const before = (await (
      await fetch(`${base}/v1/profile`, { headers: rAuth })
    ).json()) as ResidentProfileDto;
    const previousDob = before.dateOfBirth ?? null;

    const patched = await fetch(`${base}/v1/profile`, {
      method: "PATCH",
      headers: { ...rAuth, "Content-Type": "application/json" },
      body: JSON.stringify({ dateOfBirth: "1991-07-04" }),
    });
    expect(patched.status).toBe(200);
    const body = (await patched.json()) as ResidentProfileDto;
    expect(body.dateOfBirth).toBe(previousDob);
    expect(body.pendingChangeRequest?.proposed).toMatchObject({
      dateOfBirth: "1991-07-04",
    });

    const listed = await fetch(
      `${base}/v1/admin/profile-change-requests?status=pending`,
      { headers: aAuth },
    );
    expect(listed.status).toBe(200);
    const page = (await listed.json()) as Paginated<ProfileChangeRequestDto>;
    const mine = page.items.find((i) => i.id === body.pendingChangeRequest!.id);
    expect(mine?.current).toMatchObject({ dateOfBirth: previousDob });

    await fetch(
      `${base}/v1/admin/profile-change-requests/${body.pendingChangeRequest!.id}/approve`,
      {
        method: "POST",
        headers: { ...aAuth, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    const after = (await (
      await fetch(`${base}/v1/profile`, { headers: rAuth })
    ).json()) as ResidentProfileDto;
    expect(after.dateOfBirth).toBe("1991-07-04");
  });

  test("owner household add waits for staff approval", async () => {
    const resident = await otpLogin("8888888888");
    const admin = await otpLogin("9999999999");
    const rAuth = { Authorization: `Bearer ${resident.tokens.accessToken}` };
    const aAuth = { Authorization: `Bearer ${admin.tokens.accessToken}` };
    const phone = `81${String(Date.now()).slice(-8)}`;

    const added = await fetch(`${base}/v1/household/members`, {
      method: "POST",
      headers: { ...rAuth, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Pending Child", phone }),
    });
    expect(added.status).toBe(200);
    const queued = (await added.json()) as {
      pendingChangeRequest: { id: string; kind: string };
    };
    expect(queued.pendingChangeRequest.kind).toBe("household_add");

    const beforeApprove = await fetch(`${base}/v1/household/members`, { headers: rAuth });
    const beforeRows = (await beforeApprove.json()) as { phone: string | null }[];
    expect(beforeRows.some((r) => r.phone === phone)).toBe(false);

    const approved = await fetch(
      `${base}/v1/admin/profile-change-requests/${queued.pendingChangeRequest.id}/approve`,
      {
        method: "POST",
        headers: { ...aAuth, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    expect(approved.status).toBe(200);

    const after = await fetch(`${base}/v1/household/members`, { headers: rAuth });
    const afterRows = (await after.json()) as { phone: string | null; userId: string }[];
    const member = afterRows.find((r) => r.phone === phone);
    expect(member).toBeTruthy();

    const removed = await fetch(`${base}/v1/household/members/${member!.userId}`, {
      method: "DELETE",
      headers: rAuth,
    });
    expect(removed.status).toBe(200);
    const removeQueued = (await removed.json()) as {
      pendingChangeRequest: { id: string };
    };
    const pendingList = await fetch(
      `${base}/v1/admin/profile-change-requests?status=pending`,
      { headers: aAuth },
    );
    expect(pendingList.status).toBe(200);
    const pendingBody = (await pendingList.json()) as {
      items: Array<{ id: string; kind: string }>;
    };
    expect(
      pendingBody.items.some(
        (item) =>
          item.id === removeQueued.pendingChangeRequest.id &&
          item.kind === "household_remove",
      ),
    ).toBe(true);

    const approveRemove = await fetch(
      `${base}/v1/admin/profile-change-requests/${removeQueued.pendingChangeRequest.id}/approve`,
      {
        method: "POST",
        headers: { ...aAuth, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    expect(approveRemove.status).toBe(200);

    const twice = await fetch(
      `${base}/v1/admin/profile-change-requests/${queued.pendingChangeRequest.id}/approve`,
      {
        method: "POST",
        headers: { ...aAuth, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    expect(twice.status).toBe(400);

    const missing = await fetch(
      `${base}/v1/admin/profile-change-requests/${crypto.randomUUID()}/reject`,
      {
        method: "POST",
        headers: { ...aAuth, "Content-Type": "application/json" },
        body: JSON.stringify({ note: "gone" }),
      },
    );
    expect(missing.status).toBe(404);
  });
});
