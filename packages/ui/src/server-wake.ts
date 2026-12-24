export type ServerWakeStatus = "idle" | "waking" | "ready" | "unreachable";

export type WakeRetryOptions = {
  ping: (signal?: AbortSignal) => Promise<boolean>;
  signal?: AbortSignal;
  maxAttempts?: number;
  retryDelayMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Ping the API health endpoint until it responds or attempts are exhausted.
 * Used on login screens to wake sleeping hosts before the user clicks sign in.
 */
export async function wakeServerWithRetry(opts: WakeRetryOptions): Promise<boolean> {
  const maxAttempts = opts.maxAttempts ?? 8;
  const retryDelayMs = opts.retryDelayMs ?? 2500;
  const wait = opts.sleep ?? defaultSleep;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (opts.signal?.aborted) return false;
    const ok = await opts.ping(opts.signal);
    if (ok) return true;
    if (attempt < maxAttempts && !opts.signal?.aborted) {
      await wait(retryDelayMs, opts.signal);
    }
  }
  return false;
}
