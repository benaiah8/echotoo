/**
 * P0: identity-safe requestManager cleanup after cancel+retry on the same key.
 * Controllable promises only — no network.
 */
import { afterEach, describe, expect, it } from "vitest";
import { requestManager } from "./requestManager";

function controllable<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks(): Promise<void> {
  return Promise.resolve().then(() => undefined);
}

async function waitForAbortAwareFn(
  signal: AbortSignal,
  gate: ReturnType<typeof controllable<string>>,
): Promise<string> {
  if (signal.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const onAbort = () =>
    gate.reject(new DOMException("Aborted", "AbortError"));
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await gate.promise;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

afterEach(async () => {
  requestManager.cancelAll();
  // Let aborted executeRequest finally handlers decrement executingCount.
  await flushMicrotasks();
  await flushMicrotasks();
});

describe("requestManager cancel+retry identity-safe cleanup", () => {
  it("A settling after B starts must not delete B's controller or pending promise", async () => {
    const key = "cancel-race:shared";
    const otherKey = "cancel-race:other";

    const aGate = controllable<string>();
    let aCalls = 0;
    const aPromise = requestManager.execute(key, async (signal) => {
      aCalls += 1;
      return waitForAbortAwareFn(signal, aGate);
    });

    expect(requestManager.getRequestKeys()).toContain(key);

    // Other key must remain untouched throughout.
    const otherGate = controllable<string>();
    const otherPromise = requestManager.execute(
      otherKey,
      async () => otherGate.promise,
    );
    expect(requestManager.getRequestKeys()).toEqual(
      expect.arrayContaining([key, otherKey]),
    );

    // Cancel A, then start B on the same key BEFORE A's deferred finally runs.
    requestManager.cancel(key);
    expect(requestManager.getRequestKeys()).not.toContain(key);
    expect(requestManager.getRequestKeys()).toContain(otherKey);

    const bGate = controllable<string>();
    let bCalls = 0;
    let bSawAbort = false;
    const bPromise = requestManager.execute(key, async (signal) => {
      bCalls += 1;
      const onAbort = () => {
        bSawAbort = true;
        bGate.reject(new DOMException("Aborted", "AbortError"));
      };
      if (signal.aborted) {
        bSawAbort = true;
        throw new DOMException("Aborted", "AbortError");
      }
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        return await bGate.promise;
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
    });

    expect(requestManager.getRequestKeys()).toContain(key);
    expect(bCalls).toBe(1);

    // Let A settle so its finally cleanup runs while B owns the key.
    const aResult = await aPromise;
    expect(aResult.data).toBeNull();
    expect(aResult.error?.message).toBe("Aborted");
    expect(aCalls).toBe(1);

    await flushMicrotasks();
    await flushMicrotasks();

    // B's controller must still be tracked (A must not have wiped it).
    expect(requestManager.getRequestKeys()).toContain(key);
    expect(requestManager.getRequestKeys()).toContain(otherKey);

    // B remains deduplicated for other consumers.
    const bJoin = requestManager.execute(key, async () => {
      throw new Error("must not start a duplicate for key");
    });
    expect(bJoin).toBe(bPromise);
    expect(bCalls).toBe(1);

    // B remains cancelable via the public cancel API.
    requestManager.cancel(key);
    await flushMicrotasks();
    expect(bSawAbort).toBe(true);
    const bCanceled = await bPromise;
    expect(bCanceled.data).toBeNull();
    expect(bCanceled.error?.message).toBe("Aborted");
    await expect(bJoin).resolves.toEqual(bCanceled);

    // Restart successfully after cancel to prove the key slot is healthy.
    const b2Gate = controllable<string>();
    let b2Calls = 0;
    const b2Promise = requestManager.execute(key, async () => {
      b2Calls += 1;
      return b2Gate.promise;
    });
    const b2Join = requestManager.execute(key, async () => {
      throw new Error("must not start a duplicate for key");
    });
    expect(b2Join).toBe(b2Promise);
    expect(b2Calls).toBe(1);

    b2Gate.resolve("ok-b2");
    await expect(b2Promise).resolves.toEqual({ data: "ok-b2", error: null });
    expect(b2Calls).toBe(1);

    // Other key unaffected and still completes.
    otherGate.resolve("ok-other");
    await expect(otherPromise).resolves.toEqual({
      data: "ok-other",
      error: null,
    });
  });

  it("late A cleanup does not force a duplicate start; B completes once", async () => {
    const key = "cancel-race:no-duplicate";

    const aGate = controllable<string>();
    const aPromise = requestManager.execute(key, async (signal) =>
      waitForAbortAwareFn(signal, aGate),
    );

    requestManager.cancel(key);

    const bGate = controllable<string>();
    let bCalls = 0;
    const bPromise = requestManager.execute(key, async () => {
      bCalls += 1;
      return bGate.promise;
    });

    // A's settlement/finally must not clear B's pending entry.
    await aPromise;
    await flushMicrotasks();
    await flushMicrotasks();

    const joiner = requestManager.execute(key, async () => {
      bCalls += 1;
      return "duplicate";
    });
    expect(joiner).toBe(bPromise);
    expect(bCalls).toBe(1);

    bGate.resolve("from-b");
    await expect(bPromise).resolves.toEqual({ data: "from-b", error: null });
    await expect(joiner).resolves.toEqual({ data: "from-b", error: null });
    expect(bCalls).toBe(1);
  });

  it("executingCount still decrements for canceled A so concurrency slots reopen", async () => {
    const prefix = "cancel-race:concurrency";
    const gates = Array.from({ length: 5 }, () => controllable<string>());

    const firstWave = gates.map((gate, i) =>
      requestManager.execute(`${prefix}:${i}`, async (signal) =>
        waitForAbortAwareFn(signal, gate),
      ),
    );

    // At max concurrent — this 6th request should queue until a slot frees.
    let sixthStarted = false;
    const sixthGate = controllable<string>();
    const sixthPromise = requestManager.execute(`${prefix}:sixth`, async () => {
      sixthStarted = true;
      return sixthGate.promise;
    });

    await flushMicrotasks();
    expect(sixthStarted).toBe(false);

    // Cancel one in-flight request; its finally must free a concurrency slot.
    requestManager.cancel(`${prefix}:0`);
    await firstWave[0];
    await flushMicrotasks();
    await flushMicrotasks();

    expect(sixthStarted).toBe(true);

    sixthGate.resolve("sixth-ok");
    await expect(sixthPromise).resolves.toEqual({
      data: "sixth-ok",
      error: null,
    });

    // Finish remaining first-wave requests cleanly.
    for (let i = 1; i < 5; i++) {
      gates[i].resolve(`ok-${i}`);
      await expect(firstWave[i]).resolves.toEqual({
        data: `ok-${i}`,
        error: null,
      });
    }
  });
});
