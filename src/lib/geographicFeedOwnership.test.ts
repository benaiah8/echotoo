import { afterEach, describe, expect, it } from "vitest";
import { dataCache } from "./dataCache";
import {
  DISCOVERY_CONTRACT_VERSION,
  legacyDiscoveryIdentity,
  type DiscoveryIdentity,
} from "./discoveryIdentity";
import {
  discoveryRequestScope,
  GEOGRAPHIC_CACHE_OWNERSHIP,
  publishDiscoveryIdentity,
  resetDiscoveryIdentityForTests,
} from "./discoveryRequest";
import {
  __resetHomeFeedCyclesForTests,
  applyHomeFeedCycleState,
  filterUnseenCycleItems,
  getHomeFeedCycle,
  homeFeedCycleViewerKey,
  recordHomeFeedCycleDelivery,
  snapshotHomeFeedCycle,
} from "./homeFeedCycle";
import { inferHasMoreAfterPage } from "./homeFeedPagination";
import { peopleOpportunityDayCountCacheKey } from "./people/peopleOpportunityDayCountCache";
import { peopleTodayScopeTransition } from "./people/peopleDiscoverToday";
import { tagCatalogScopeAction } from "../hooks/useBoundedTagCatalogBrowser";
import { hiddenDiscoveryPresentation } from "./useBrowsingDiscoveryScope";

const addis: DiscoveryIdentity = {
  version: DISCOVERY_CONTRACT_VERSION,
  mode: "ethiopia",
  countryCode: "ET",
  center: { latitude: 9.03, longitude: 38.74 },
  radiusMeters: 50000,
  placeId: 344979,
  timeZone: "Africa/Addis_Ababa",
};

const lasVegas: DiscoveryIdentity = {
  version: DISCOVERY_CONTRACT_VERSION,
  mode: "international",
  countryCode: "US",
  center: { latitude: 36.17, longitude: -115.14 },
  radiusMeters: 50000,
  placeId: 5506956,
  timeZone: "America/Los_Angeles",
};

describe("geographic feed ownership", () => {
  afterEach(() => {
    resetDiscoveryIdentityForTests();
    __resetHomeFeedCyclesForTests();
  });

  it("keeps Addis traversal when Las Vegas is exhausted and restores it on return", () => {
    resetDiscoveryIdentityForTests();
    publishDiscoveryIdentity(addis);
    const addisKey = homeFeedCycleViewerKey("viewer-a");
    const seen = recordHomeFeedCycleDelivery(getHomeFeedCycle(addisKey), {
      deliveredItems: [{ id: "addis-1" }, { id: "addis-2" }],
      requestOffset: 0,
      consumedOffset: 15,
      count: 210,
      countIsAuthoritative: true,
    });
    applyHomeFeedCycleState(addisKey, seen);
    expect(snapshotHomeFeedCycle(addisKey).cycleSeenIds).toEqual([
      "addis-1",
      "addis-2",
    ]);

    publishDiscoveryIdentity(lasVegas);
    const vegasKey = homeFeedCycleViewerKey("viewer-a");
    expect(vegasKey).not.toBe(addisKey);
    expect(getHomeFeedCycle(vegasKey).cycleSeenIds.size).toBe(0);
    expect(getHomeFeedCycle(vegasKey).authoritativeCount).toBeNull();
    const vegasExhausted = recordHomeFeedCycleDelivery(getHomeFeedCycle(vegasKey), {
      deliveredItems: [],
      requestOffset: 0,
      consumedOffset: 0,
      count: 0,
      countIsAuthoritative: false,
    });
    expect(vegasExhausted.authoritativeCount).toBeNull();

    publishDiscoveryIdentity(addis);
    expect(homeFeedCycleViewerKey("viewer-a")).toBe(addisKey);
    const restored = snapshotHomeFeedCycle(addisKey);
    expect(restored.cycleSeenIds).toEqual(["addis-1", "addis-2"]);
    expect(restored.cursorOffset).toBe(15);
    expect(restored.authoritativeCount).toBe(210);
  });

  it("does not treat client-filtered rows as backend exhaustion", () => {
    const seen = new Set(["p1", "p2"]);
    const delivered = filterUnseenCycleItems(
      [{ id: "p1" }, { id: "p2" }],
      seen
    );
    expect(delivered).toEqual([]);
    expect(
      inferHasMoreAfterPage({
        consumedOffsetThisPage: 15,
        requestedLimit: 15,
        nextOffset: 15,
        count: 210,
        countIsAuthoritative: true,
      })
    ).toBe(true);
    expect(
      inferHasMoreAfterPage({
        consumedOffsetThisPage: 0,
        requestedLimit: 15,
        nextOffset: 0,
        count: 210,
        countIsAuthoritative: true,
      })
    ).toBe(false);
  });

  it("isolates browsing cycles by viewer and keeps a same-user key stable", () => {
    publishDiscoveryIdentity(addis);
    const first = homeFeedCycleViewerKey("viewer-a");
    const other = homeFeedCycleViewerKey("viewer-b");
    expect(other).not.toBe(first);
    expect(homeFeedCycleViewerKey("viewer-a")).toBe(first);
    const stored = recordHomeFeedCycleDelivery(getHomeFeedCycle(first), {
      deliveredItems: [{ id: "seen-post" }],
      requestOffset: 0,
      consumedOffset: 15,
      count: 40,
      countIsAuthoritative: true,
    });
    applyHomeFeedCycleState(first, stored);
    expect([...getHomeFeedCycle(first).cycleSeenIds]).toEqual(["seen-post"]);
    expect(getHomeFeedCycle(other).cycleSeenIds.size).toBe(0);
  });

  it("versions geographic cache keys without moving the legacy key", () => {
    publishDiscoveryIdentity(legacyDiscoveryIdentity);
    expect(discoveryRequestScope()).toBe("");
    const legacyFeed = dataCache.generateFeedKey({
      type: "all",
      limit: 15,
      offset: 0,
      viewerProfileId: "viewer-a",
    });
    publishDiscoveryIdentity(addis);
    const addisScope = discoveryRequestScope();
    expect(addisScope).toContain(GEOGRAPHIC_CACHE_OWNERSHIP);
    expect(addisScope).toContain("ethiopia");
    const addisFeed = dataCache.generateFeedKey({
      type: "all",
      limit: 15,
      offset: 0,
      viewerProfileId: "viewer-a",
    });
    expect(addisFeed).not.toBe(legacyFeed);
    expect(addisFeed.endsWith(addisScope)).toBe(true);
    publishDiscoveryIdentity(lasVegas);
    const vegasFeed = dataCache.generateFeedKey({
      type: "all",
      limit: 15,
      offset: 0,
      viewerProfileId: "viewer-a",
    });
    expect(vegasFeed).not.toBe(addisFeed);
    publishDiscoveryIdentity(addis);
    expect(
      dataCache.generateFeedKey({
        type: "all",
        limit: 15,
        offset: 0,
        viewerProfileId: "viewer-a",
      })
    ).toBe(addisFeed);
  });

  it("drops hidden People rows without changing the held request scope", () => {
    const held = ":addis:g2";
    const live = ":vegas:g2";
    expect(
      hiddenDiscoveryPresentation({
        follow: false,
        liveScope: live,
        heldScope: held,
        hasPaintedRows: true,
      })
    ).toEqual({ requestScope: held, dropPaintedRows: true });
    expect(
      hiddenDiscoveryPresentation({
        follow: true,
        liveScope: live,
        heldScope: held,
        hasPaintedRows: true,
      }).requestScope
    ).toBe(live);
    expect(
      peopleTodayScopeTransition({
        enabled: false,
        previousScope: held,
        nextScope: live,
      })
    ).toBe("invalidate");
    expect(
      peopleTodayScopeTransition({
        enabled: true,
        previousScope: held,
        nextScope: live,
      })
    ).toBe("reload");
  });

  it("reloads geographic tags and calendar keys for the new city and leaves Duo alone", () => {
    expect(
      tagCatalogScopeAction({ enabled: false, loadedScope: "addis", scope: "vegas" })
    ).toBe("invalidate");
    expect(
      tagCatalogScopeAction({ enabled: true, loadedScope: "addis", scope: "vegas" })
    ).toBe("load");
    expect(
      tagCatalogScopeAction({ enabled: true, loadedScope: "vegas", scope: "vegas" })
    ).toBe("idle");

    publishDiscoveryIdentity(addis);
    const discover = peopleOpportunityDayCountCacheKey({
      userId: "viewer-a",
      surface: "discover_events",
      monthStartYmd: "2026-12-01",
    });
    const duo = peopleOpportunityDayCountCacheKey({
      userId: "viewer-a",
      surface: "duo",
      monthStartYmd: "2026-12-01",
    });
    publishDiscoveryIdentity(lasVegas);
    expect(
      peopleOpportunityDayCountCacheKey({
        userId: "viewer-a",
        surface: "discover_events",
        monthStartYmd: "2026-12-01",
      })
    ).not.toBe(discover);
    expect(
      peopleOpportunityDayCountCacheKey({
        userId: "viewer-a",
        surface: "duo",
        monthStartYmd: "2026-12-01",
      })
    ).toBe(duo);
  });
});
