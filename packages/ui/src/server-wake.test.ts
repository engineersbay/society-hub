import { describe, expect, test } from "bun:test";
import { defaultSleep, wakeServerWithRetry } from "./server-wake";

describe("wakeServerWithRetry", () => {
  test("returns true immediately when first ping succeeds", async () => {
    let calls = 0;
    const ok = await wakeServerWithRetry({
      ping: async () => {
        calls += 1;
        return true;
      },
      sleep: async () => {},
    });
    expect(ok).toBe(true);
    expect(calls).toBe(1);
  });

  test("retries until ping succeeds", async () => {
    let calls = 0;
    let sleeps = 0;
    const ok = await wakeServerWithRetry({
      ping: async () => {
        calls += 1;
        return calls === 3;
      },
      maxAttempts: 5,
      retryDelayMs: 10,
      sleep: async () => {
        sleeps += 1;
      },
    });
    expect(ok).toBe(true);
    expect(calls).toBe(3);
    expect(sleeps).toBe(2);
  });

  test("returns false after maxAttempts fail", async () => {
    let calls = 0;
    const ok = await wakeServerWithRetry({
      ping: async () => {
        calls += 1;
        return false;
      },
      maxAttempts: 3,
      retryDelayMs: 1,
      sleep: async () => {},
    });
    expect(ok).toBe(false);
    expect(calls).toBe(3);
  });

  test("stops early when aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    let calls = 0;
    const ok = await wakeServerWithRetry({
      ping: async () => {
        calls += 1;
        return true;
      },
      signal: ac.signal,
    });
    expect(ok).toBe(false);
    expect(calls).toBe(0);
  });

  test("defaultSleep resolves on timer and on abort", async () => {
    await defaultSleep(5);

    const ac = new AbortController();
    const pending = defaultSleep(5000, ac.signal);
    ac.abort();
    await pending;

    await defaultSleep(5000, ac.signal);
  });
});
