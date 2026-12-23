import { describe, expect, it } from "vitest";
import {
  LIST_MEDIA_SPECULATIVE_CONCURRENCY,
  __resetListMediaAdmissionQueueForTests,
  readListMediaAdmissionStats,
  requestListMediaPreparation,
  settleListMediaPreparation,
} from "./listMediaAdmissionQueue";

function speculative(
  key: string,
  extras: Partial<{
    distancePx: number;
    generation: number;
    stillEligible: () => boolean;
    onGrant: () => void;
  }> = {},
) {
  return requestListMediaPreparation({
    key,
    distancePx: extras.distancePx ?? 10,
    visible: false,
    generation: extras.generation ?? 1,
    stillEligible: extras.stillEligible ?? (() => true),
    onGrant: extras.onGrant ?? (() => {}),
  });
}

describe("list media admission queue", () => {
  it("grants visible media immediately and dedupes speculative work", () => {
    __resetListMediaAdmissionQueueForTests();
    let visibleGrants = 0;
    requestListMediaPreparation({
      key: "visible",
      distancePx: 0,
      visible: true,
      generation: 1,
      stillEligible: () => true,
      onGrant: () => {
        visibleGrants += 1;
      },
    });
    expect(visibleGrants).toBe(1);
    expect(readListMediaAdmissionStats().activePreparations).toBe(0);

    let speculativeGrants = 0;
    const first = speculative("far", {
      distancePx: 900,
      onGrant: () => {
        speculativeGrants += 1;
      },
    });
    speculative("far", {
      distancePx: 800,
      generation: 2,
      onGrant: () => {
        speculativeGrants += 1;
      },
    });
    expect(speculativeGrants).toBe(1);
    expect(readListMediaAdmissionStats().deduped).toBe(1);
    first();
  });

  it("limits concurrent speculative preparation and frees a failed slot", () => {
    __resetListMediaAdmissionQueueForTests();
    const granted: string[] = [];
    for (let i = 0; i < LIST_MEDIA_SPECULATIVE_CONCURRENCY + 2; i += 1) {
      speculative(`img-${i}`, {
        distancePx: i * 10,
        onGrant: () => granted.push(`img-${i}`),
      });
    }
    expect(granted).toHaveLength(LIST_MEDIA_SPECULATIVE_CONCURRENCY);
    expect(readListMediaAdmissionStats().queueDepth).toBe(2);
    settleListMediaPreparation(granted[0], "failed");
    expect(granted).toHaveLength(LIST_MEDIA_SPECULATIVE_CONCURRENCY + 1);
    expect(readListMediaAdmissionStats().failed).toBe(1);
  });

  it("drops a queued request that is no longer eligible", () => {
    __resetListMediaAdmissionQueueForTests();
    const keys = ["a", "b", "c", "stale"];
    for (const key of keys) {
      speculative(key, {
        distancePx: key === "stale" ? 50 : 10,
        stillEligible: () => key !== "stale",
      });
    }
    settleListMediaPreparation("a", "loaded");
    expect(readListMediaAdmissionStats().dropped).toBeGreaterThan(0);
    __resetListMediaAdmissionQueueForTests();
  });

  it("releases a granted slot when the consumer cancels before completion", () => {
    __resetListMediaAdmissionQueueForTests();
    const granted: string[] = [];
    const cleanups = [];
    for (let i = 0; i < LIST_MEDIA_SPECULATIVE_CONCURRENCY; i += 1) {
      cleanups.push(
        speculative(`hold-${i}`, {
          onGrant: () => granted.push(`hold-${i}`),
        }),
      );
    }
    expect(readListMediaAdmissionStats().activePreparations).toBe(
      LIST_MEDIA_SPECULATIVE_CONCURRENCY,
    );
    cleanups[0]();
    expect(readListMediaAdmissionStats().activePreparations).toBe(
      LIST_MEDIA_SPECULATIVE_CONCURRENCY - 1,
    );
    speculative("next", {
      onGrant: () => granted.push("next"),
    });
    expect(granted).toContain("next");
  });

  it("removes a pending request canceled before grant", () => {
    __resetListMediaAdmissionQueueForTests();
    for (let i = 0; i < LIST_MEDIA_SPECULATIVE_CONCURRENCY; i += 1) {
      speculative(`hold-${i}`);
    }
    const cancel = speculative("queued");
    expect(readListMediaAdmissionStats().queueDepth).toBe(1);
    cancel();
    expect(readListMediaAdmissionStats().queueDepth).toBe(0);
    expect(readListMediaAdmissionStats().canceled).toBeGreaterThan(0);
  });

  it("ignores a late settlement from an obsolete generation", () => {
    __resetListMediaAdmissionQueueForTests();
    speculative("same", { generation: 1 });
    settleListMediaPreparation("same", "released", 1);
    speculative("same", { generation: 2 });
    expect(readListMediaAdmissionStats().activePreparations).toBe(1);
    settleListMediaPreparation("same", "loaded", 1);
    expect(readListMediaAdmissionStats().activePreparations).toBe(1);
    settleListMediaPreparation("same", "loaded", 2);
    expect(readListMediaAdmissionStats().activePreparations).toBe(0);
  });

  it("keeps a shared grant until the last consumer settles", () => {
    __resetListMediaAdmissionQueueForTests();
    const first = speculative("shared");
    const second = speculative("shared", { generation: 2 });
    expect(readListMediaAdmissionStats().activePreparations).toBe(1);
    first();
    expect(readListMediaAdmissionStats().activePreparations).toBe(1);
    second();
    expect(readListMediaAdmissionStats().activePreparations).toBe(0);
  });

  it("treats repeated cleanup and settlement as idempotent", () => {
    __resetListMediaAdmissionQueueForTests();
    const cleanup = speculative("once");
    cleanup();
    cleanup();
    settleListMediaPreparation("once", "loaded");
    settleListMediaPreparation("once", "released");
    expect(readListMediaAdmissionStats().activePreparations).toBe(0);
  });

  it("continues granting after repeated cancellations and does not starve visible media", () => {
    __resetListMediaAdmissionQueueForTests();
    for (let i = 0; i < 8; i += 1) {
      const cleanup = speculative(`cycle-${i}`);
      cleanup();
    }
    let visible = 0;
    requestListMediaPreparation({
      key: "now",
      distancePx: 0,
      visible: true,
      generation: 1,
      stillEligible: () => true,
      onGrant: () => {
        visible += 1;
      },
    });
    expect(visible).toBe(1);
    const granted: string[] = [];
    speculative("later", {
      onGrant: () => granted.push("later"),
    });
    expect(granted).toEqual(["later"]);
  });

  it("does not permanently block after a failed preparation", () => {
    __resetListMediaAdmissionQueueForTests();
    speculative("fail");
    settleListMediaPreparation("fail", "failed");
    const granted: string[] = [];
    speculative("retry", {
      onGrant: () => granted.push("retry"),
    });
    expect(granted).toEqual(["retry"]);
  });
});
