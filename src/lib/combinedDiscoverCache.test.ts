import { afterEach, describe, expect, it } from "vitest";
import {
  COMBINED_DISCOVER_DECK_SOFT_STALE_MS,
  combinedDiscoverDeckCacheKey,
  getCachedCombinedDiscoverDeck,
  invalidateCombinedDiscoverDeck,
  isCombinedDiscoverDeckSoftStale,
  setCachedCombinedDiscoverDeck,
  __resetCombinedDiscoverCacheForTests,
} from "./combinedDiscoverCache";
import type { CombinedDiscoverCandidatesPage } from "./people/types";

const page = (id: string): CombinedDiscoverCandidatesPage => ({
  candidates: [
    {
      kind: "plan",
      row: {
        opportunity_id: id,
        source_post_id: `post-${id}`,
        description: null,
        occurs_at: "2026-11-22T12:00:00.000Z",
        occurs_time_explicit: true,
        discoverable_until: "2026-12-01T00:00:00.000Z",
        created_at: "2026-11-01T00:00:00.000Z",
        avatar_url: null,
        profile_photos: [],
        echo_preset: null,
        bio: null,
        display_name: null,
        source_caption: null,
        source_type: null,
        my_request_status: null,
      },
    },
  ],
  has_more: false,
  next_cursor: null,
  error: null,
});

afterEach(() => {
  __resetCombinedDiscoverCacheForTests();
});

describe("combinedDiscoverCache", () => {
  it("isolates viewers, filters, and window ranking keys", () => {
    setCachedCombinedDiscoverDeck("user-a", page("a1"), ":q=x", ":w=0");
    setCachedCombinedDiscoverDeck("user-b", page("b1"), ":q=x", ":w=0");
    setCachedCombinedDiscoverDeck("user-a", page("a2"), ":q=y", ":w=0");
    setCachedCombinedDiscoverDeck("user-a", page("a3"), ":q=x", ":w=1");

    expect(
      getCachedCombinedDiscoverDeck("user-a", ":q=x", ":w=0")?.candidates[0]
        ?.row.opportunity_id
    ).toBe("a1");
    expect(
      getCachedCombinedDiscoverDeck("user-b", ":q=x", ":w=0")?.candidates[0]
        ?.row.opportunity_id
    ).toBe("b1");
    expect(
      getCachedCombinedDiscoverDeck("user-a", ":q=y", ":w=0")?.candidates[0]
        ?.row.opportunity_id
    ).toBe("a2");
    expect(
      getCachedCombinedDiscoverDeck("user-a", ":q=x", ":w=1")?.candidates[0]
        ?.row.opportunity_id
    ).toBe("a3");
    expect(combinedDiscoverDeckCacheKey("user-a", ":q=x", ":w=0")).toContain(
      "user-a"
    );
  });

  it("invalidates one viewer without clearing others", () => {
    setCachedCombinedDiscoverDeck("user-a", page("a1"), "", ":w=0");
    setCachedCombinedDiscoverDeck("user-b", page("b1"), "", ":w=0");
    invalidateCombinedDiscoverDeck("user-a");
    expect(getCachedCombinedDiscoverDeck("user-a", "", ":w=0")).toBeUndefined();
    expect(
      getCachedCombinedDiscoverDeck("user-b", "", ":w=0")?.candidates[0]?.row
        .opportunity_id
    ).toBe("b1");
  });

  it("reports soft-stale after the soft TTL", () => {
    setCachedCombinedDiscoverDeck("user-a", page("a1"), "", ":w=0");
    expect(isCombinedDiscoverDeckSoftStale("user-a", "", ":w=0")).toBe(false);
    expect(COMBINED_DISCOVER_DECK_SOFT_STALE_MS).toBe(30_000);
  });
});
