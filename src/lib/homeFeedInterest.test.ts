import { describe, expect, it } from "vitest";
import {
  HomeFeedInterestRestUnsupportedError,
  compareFeedInterestOrder,
  hasActiveHomeFeedInterestPrefs,
  homeFeedInterestCacheSegments,
  interestBucketForPost,
  normalizeHomeFeedInterestOptions,
  postPassesExcludeTags,
  postPassesIncludeUntagged,
  restFeedSupportsInterestSemantics,
} from "./homeFeedInterest";
import { feedOptionsForCacheKey } from "../api/queries/getPublicFeed";
import { dataCache } from "./dataCache";

describe("homeFeedInterest defaults", () => {
  it("empty preferences are inactive (legacy feed)", () => {
    expect(hasActiveHomeFeedInterestPrefs({})).toBe(false);
    expect(
      hasActiveHomeFeedInterestPrefs({
        interestedTags: [],
        excludeTags: [],
        includeUntagged: true,
      })
    ).toBe(false);
    expect(restFeedSupportsInterestSemantics({})).toBe(true);
  });

  it("active prefs disable REST fallback", () => {
    expect(
      restFeedSupportsInterestSemantics({ excludeTags: ["loud"] })
    ).toBe(false);
    expect(
      restFeedSupportsInterestSemantics({ interestedTags: ["coffee"] })
    ).toBe(false);
    expect(
      restFeedSupportsInterestSemantics({ includeUntagged: false })
    ).toBe(false);
    expect(new HomeFeedInterestRestUnsupportedError().code).toBe(
      "HOME_FEED_INTEREST_REST_UNSUPPORTED"
    );
  });
});

describe("exclusion wins + any-tag matching", () => {
  it("normalizes and drops interested tags that are also excluded", () => {
    const n = normalizeHomeFeedInterestOptions({
      interestedTags: ["#Coffee", "Tea"],
      excludeTags: ["tea"],
    });
    expect(n.interestedTags).toEqual(["coffee"]);
    expect(n.excludeTags).toEqual(["tea"]);
  });

  it("excludes posts with ANY excluded tag; keeps null/empty tags", () => {
    expect(postPassesExcludeTags(["coffee", "loud"], ["loud"])).toBe(false);
    expect(postPassesExcludeTags(["coffee"], ["loud"])).toBe(true);
    expect(postPassesExcludeTags(null, ["loud"])).toBe(true);
    expect(postPassesExcludeTags([], ["loud"])).toBe(true);
    expect(postPassesExcludeTags(["coffee"], null)).toBe(true);
  });

  it("untagged NULL and empty-array handling", () => {
    expect(postPassesIncludeUntagged(null, true)).toBe(true);
    expect(postPassesIncludeUntagged([], true)).toBe(true);
    expect(postPassesIncludeUntagged(null, false)).toBe(false);
    expect(postPassesIncludeUntagged([], false)).toBe(false);
    expect(postPassesIncludeUntagged(["a"], false)).toBe(true);
  });
});

describe("interested-first ordering + friends", () => {
  it("boosts any interested tag match; friends ignore boost", () => {
    expect(interestBucketForPost(["coffee", "x"], ["tea", "coffee"], false)).toBe(
      1
    );
    expect(interestBucketForPost(["walk"], ["coffee"], false)).toBe(0);
    expect(interestBucketForPost(["coffee"], ["coffee"], true)).toBe(0);
    expect(interestBucketForPost(["coffee"], null, false)).toBe(0);
  });

  it("stable sort: bucket DESC, created_at DESC, id DESC", () => {
    const rows = [
      { interest_bucket: 0, created_at: "2026-01-02", id: "b" },
      { interest_bucket: 1, created_at: "2026-01-01", id: "a" },
      { interest_bucket: 1, created_at: "2026-01-03", id: "c" },
      { interest_bucket: 0, created_at: "2026-01-02", id: "a" },
    ];
    const sorted = [...rows].sort(compareFeedInterestOrder);
    expect(sorted.map((r) => r.id)).toEqual(["c", "a", "b", "a"]);
    // pagination identity: same comparator across pages
    const page0 = sorted.slice(0, 2);
    const page1 = sorted.slice(2, 4);
    expect(page0).toHaveLength(2);
    expect(page1).toHaveLength(2);
    expect([...page0, ...page1].map((r) => r.id)).toEqual(
      sorted.map((r) => r.id)
    );
  });
});

describe("cache identity", () => {
  it("default prefs keep legacy cache key; active prefs change it", () => {
    const base = feedOptionsForCacheKey({ limit: 12, offset: 0 });
    const withEmpty = feedOptionsForCacheKey({
      limit: 12,
      offset: 0,
      interestedTags: [],
      excludeTags: [],
      includeUntagged: true,
    });
    expect(dataCache.generateFeedKey(base)).toBe(
      dataCache.generateFeedKey(withEmpty)
    );

    const withInterest = feedOptionsForCacheKey({
      limit: 12,
      offset: 0,
      interestedTags: ["coffee"],
    });
    expect(dataCache.generateFeedKey(withInterest)).not.toBe(
      dataCache.generateFeedKey(base)
    );
    expect(homeFeedInterestCacheSegments({ interestedTags: ["coffee"] })).toEqual([
      "i:coffee",
    ]);
  });

  it("friends-only key unchanged when interest empty", () => {
    const a = feedOptionsForCacheKey({ friendsOnly: true, limit: 12 });
    const b = feedOptionsForCacheKey({
      friendsOnly: true,
      limit: 12,
      interestedTags: [],
      includeUntagged: true,
    });
    expect(dataCache.generateFeedKey(a)).toBe(dataCache.generateFeedKey(b));
    expect(a.filters).toEqual(["friends"]);
  });
});
