import { describe, expect, it } from "vitest";
import {
  LIST_MEDIA_SPECULATIVE_CONCURRENCY,
  __resetListMediaAdmissionQueueForTests,
  readListMediaAdmissionStats,
  requestListMediaPreparation,
  settleListMediaPreparation,
} from "./listMediaAdmissionQueue";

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

    let speculative = 0;
    const first = requestListMediaPreparation({
      key: "far",
      distancePx: 900,
      visible: false,
      generation: 1,
      stillEligible: () => true,
      onGrant: () => {
        speculative += 1;
      },
    });
    requestListMediaPreparation({
      key: "far",
      distancePx: 800,
      visible: false,
      generation: 2,
      stillEligible: () => true,
      onGrant: () => {
        speculative += 1;
      },
    });
    expect(speculative).toBe(1);
    expect(readListMediaAdmissionStats().deduped).toBe(1);
    first();
  });

  it("limits concurrent speculative preparation and frees a failed slot", () => {
    __resetListMediaAdmissionQueueForTests();
    const granted: string[] = [];
    for (let i = 0; i < LIST_MEDIA_SPECULATIVE_CONCURRENCY + 2; i += 1) {
      requestListMediaPreparation({
        key: `img-${i}`,
        distancePx: i * 10,
        visible: false,
        generation: 1,
        stillEligible: () => true,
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
      requestListMediaPreparation({
        key,
        distancePx: key === "stale" ? 50 : 10,
        visible: false,
        generation: 1,
        stillEligible: () => key !== "stale",
        onGrant: () => {},
      });
    }
    settleListMediaPreparation("a", "loaded");
    expect(readListMediaAdmissionStats().dropped).toBeGreaterThan(0);
    __resetListMediaAdmissionQueueForTests();
  });
});
