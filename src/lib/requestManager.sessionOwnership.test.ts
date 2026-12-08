/**
 * Session ownership of requestManager work.
 * Controllable promises only. No network and no production identities.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requestManager } from "./requestManager";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
  getSessionGeneration,
} from "./sessionOwnership";

function controllable<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function flush(): Promise<void> {
  return Promise.resolve().then(() => undefined);
}

async function fillSlots(label: string): Promise<{
  releaseOne: () => void;
  releaseAt: (index: number) => void;
  done: Promise<unknown>[];
}> {
  const gates = Array.from({ length: 5 }, () => controllable<string>());
  const done = gates.map((gate, index) =>
    requestManager.execute(`${label}:${index}`, async () => gate.promise)
  );
  await flush();
  return {
    done,
    releaseOne: () => gates[0].resolve("slot"),
    releaseAt: (index: number) => gates[index].resolve("slot"),
  };
}

describe("requestManager session ownership", () => {
  beforeEach(() => {
    __resetSessionOwnershipForTests();
    applyBootstrapSession("user-a");
    requestManager.cancelAll();
  });

  afterEach(async () => {
    requestManager.cancelAll();
    await flush();
    __resetSessionOwnershipForTests();
  });

  it("does not run a queued account A request after the session becomes B", async () => {
    const { releaseOne, done } = await fillSlots("queue-owner");
    let started = 0;
    const queued = requestManager.execute("pair_up_get:post-1", async () => {
      started += 1;
      return "from-a-body-but-live-session";
    });
    await flush();
    expect(started).toBe(0);

    applySessionAuthEvent("SIGNED_IN", "user-b");
    requestManager.abandonStaleSessionRequests();
    releaseOne();
    await flush();
    await flush();

    const result = await queued;
    expect(started).toBe(0);
    expect(result.data).toBeNull();
    expect(result.error).toBeInstanceOf(Error);
    expect((result.error as Error).message).toBe("SessionSuperseded");

    let bStarted = 0;
    const next = requestManager.execute("pair_up_get:post-1", async () => {
      bStarted += 1;
      return "account-b";
    });
    await flush();
    expect(bStarted).toBe(1);
    await expect(next).resolves.toEqual({ data: "account-b", error: null });
    await Promise.all(done);
  });

  it("does not let account B join account A's in-flight promise for the same key", async () => {
    const gate = controllable<string>();
    let aStarted = 0;
    const aPromise = requestManager.execute("pair_up_get:post-1", async () => {
      aStarted += 1;
      return gate.promise;
    });
    await flush();
    expect(aStarted).toBe(1);

    applySessionAuthEvent("SIGNED_IN", "user-b");
    let bStarted = 0;
    const bPromise = requestManager.execute("pair_up_get:post-1", async () => {
      bStarted += 1;
      return "account-b";
    });
    expect(bPromise).not.toBe(aPromise);
    await flush();
    expect(bStarted).toBe(1);
    await expect(bPromise).resolves.toEqual({ data: "account-b", error: null });

    gate.resolve("account-a-late");
    const aResult = await aPromise;
    expect(aResult.data).toBeNull();
    expect((aResult.error as Error).message).toBe("SessionSuperseded");
  });

  it("still dedupes the same key inside one session and across a token refresh", async () => {
    const gate = controllable<string>();
    let calls = 0;
    const first = requestManager.execute("shared:key", async () => {
      calls += 1;
      return gate.promise;
    });
    applySessionAuthEvent("TOKEN_REFRESHED", "user-a");
    expect(getSessionGeneration()).toBe(1);
    const second = requestManager.execute("shared:key", async () => {
      calls += 1;
      return "other";
    });
    expect(second).toBe(first);
    expect(calls).toBe(1);
    gate.resolve("same");
    await expect(first).resolves.toEqual({ data: "same", error: null });
    await expect(second).resolves.toEqual({ data: "same", error: null });
  });

  it("settles a queued request on logout and keeps a later request", async () => {
    const { done } = await fillSlots("logout");
    let started = 0;
    const queued = requestManager.execute("queued:logout", async () => {
      started += 1;
      return "should-not-run";
    });
    applySessionAuthEvent("SIGNED_OUT", null);
    requestManager.abandonStaleSessionRequests();
    const result = await queued;
    expect(started).toBe(0);
    expect((result.error as Error).message).toBe("SessionSuperseded");

    applySessionAuthEvent("SIGNED_IN", "user-b");
    const next = requestManager.execute("queued:logout", async () => "fresh");
    await expect(next).resolves.toEqual({ data: "fresh", error: null });
    await Promise.all(done);
  });

  it("keeps a newer in-flight request when the older generation settles", async () => {
    const aGate = controllable<string>();
    const aPromise = requestManager.execute("race:key", async () => aGate.promise);
    applySessionAuthEvent("SIGNED_IN", "user-b");
    const bGate = controllable<string>();
    let bCalls = 0;
    const bPromise = requestManager.execute("race:key", async () => {
      bCalls += 1;
      return bGate.promise;
    });
    aGate.resolve("late-a");
    await aPromise;
    await flush();
    const joiner = requestManager.execute("race:key", async () => {
      bCalls += 1;
      return "duplicate";
    });
    expect(joiner).toBe(bPromise);
    expect(bCalls).toBe(1);
    bGate.resolve("from-b");
    await expect(bPromise).resolves.toEqual({ data: "from-b", error: null });
  });

  it("distinguishes an explicit cancel from session supersession", async () => {
    const running = requestManager.execute(
      "cancel:one",
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
          if (signal.aborted) onAbort();
          else signal.addEventListener("abort", onAbort, { once: true });
        })
    );
    requestManager.cancel("cancel:one");
    const canceled = await running;
    expect((canceled.error as Error).message).toBe("Aborted");
  });

  it("keeps high priority ahead of low when one slot opens", async () => {
    const { releaseOne } = await fillSlots("priority");
    const order: string[] = [];
    const highGate = controllable<string>();
    const low = requestManager.execute(
      "prio:low",
      async () => {
        order.push("low");
        return "low";
      },
      "low"
    );
    const high = requestManager.execute(
      "prio:high",
      async () => {
        order.push("high");
        return highGate.promise;
      },
      "high"
    );
    releaseOne();
    await flush();
    await flush();
    expect(order).toEqual(["high"]);
    highGate.resolve("high");
    await expect(high).resolves.toEqual({ data: "high", error: null });
    await flush();
    expect(order).toEqual(["high", "low"]);
    await expect(low).resolves.toEqual({ data: "low", error: null });
  });

  it("does not store a pair-up row when the queued caller is superseded", async () => {
    const cache = new Map<string, string>();
    const userId = "user-a";
    const sourcePostId = "post-1";
    const { releaseOne, done } = await fillSlots("pair");
    const writeIfOwned = requestManager
      .execute(`pair_up_get:${sourcePostId}`, async () => "row-for-live-session")
      .then((result) => {
        if (result.error) throw result.error;
        cache.set(`${userId}:${sourcePostId}`, result.data as string);
      });
    applySessionAuthEvent("SIGNED_IN", "user-b");
    requestManager.abandonStaleSessionRequests();
    releaseOne();
    await expect(writeIfOwned).rejects.toThrow("SessionSuperseded");
    expect(cache.size).toBe(0);
    await Promise.all(done);
  });

  it("rapid A to B to A does not reuse an older promise", async () => {
    const firstGate = controllable<string>();
    const first = requestManager.execute("rapid:key", async () => firstGate.promise);
    applySessionAuthEvent("SIGNED_IN", "user-b");
    requestManager.abandonStaleSessionRequests();
    const second = requestManager.execute("rapid:key", async () => "b");
    await expect(second).resolves.toEqual({ data: "b", error: null });
    applySessionAuthEvent("SIGNED_IN", "user-a");
    requestManager.abandonStaleSessionRequests();
    const third = requestManager.execute("rapid:key", async () => "a-again");
    expect(third).not.toBe(first);
    expect(third).not.toBe(second);
    await expect(third).resolves.toEqual({ data: "a-again", error: null });
    const late = await first;
    expect((late.error as Error).message).toBe("SessionSuperseded");
  });

  it("keeps Pair Up from applying a result before the error check", () => {
    const source = readFileSync(
      join(__dirname, "../api/services/pairUp.ts"),
      "utf8"
    );
    const single = source.slice(
      source.indexOf("export async function getMyPairUpForSource"),
      source.indexOf("export async function getMyPairUpsForSources")
    );
    expect(single.indexOf("if (result.error) throw result.error")).toBeLessThan(
      single.indexOf("applyFetchedPairUpJoinState")
    );
    const isolation = readFileSync(
      join(__dirname, "sessionIsolation.ts"),
      "utf8"
    );
    expect(isolation).toContain("abandonStaleSessionRequests()");
  });
});
