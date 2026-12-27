/**
 * Home Feed Ranking V2 — final local fixtures (ranking + unseen gaps).
 * No production SQL. Hard-exclude Not Interested. Unified score (no interest_bucket lead).
 */
import { describe, expect, it } from "vitest";
import {
  announcePtsV2,
  compareHomeFeedRowsV2,
  countMatchingInterestedTags,
  engagementPtsV2,
  freshnessPtsV2,
  interestPtsV2,
  isTrueDefaultAllRankContext,
  adminBoostPtsV2,
  rankHomeFeedRowsV2,
  scoreHomeFeedRowV2,
  summarizeTypeMix,
  urgencyPtsV2,
  type HomeFeedRankPrefsV2,
  type HomeFeedRankRowV2,
} from "./homeFeedRankingV2";
import {
  V2_ADDIS_TODAY,
  V2_NOW_MS,
  buildManyEventsFewPosts,
  buildManyPostsFewEvents,
  buildRankingV2Corpus,
  eligibleForDiscovery,
} from "./homeFeedRankingV2.fixtures";
import {
  buildUnseenHomeReplacementPage,
  filterUnseenCycleItems,
  recordHomeFeedCycleDelivery,
  startNextHomeFeedCycle,
  type HomeFeedCycleState,
} from "./homeFeedCycle";
import fs from "node:fs";
import path from "node:path";

const EMPTY: HomeFeedRankPrefsV2 = {
  interestedTags: [],
  excludedTags: [],
};

const MUSIC_SPORTS: HomeFeedRankPrefsV2 = {
  interestedTags: ["music", "sports"],
  excludedTags: [],
};

const NO_GAMING: HomeFeedRankPrefsV2 = {
  interestedTags: [],
  excludedTags: ["gaming"],
};

const MUSIC_NO_GAMING: HomeFeedRankPrefsV2 = {
  interestedTags: ["music"],
  excludedTags: ["gaming"],
};

function rank(
  rows: readonly HomeFeedRankRowV2[],
  prefs: HomeFeedRankPrefsV2
) {
  const eligible = eligibleForDiscovery(rows, prefs.excludedTags, "hard_exclude");
  return rankHomeFeedRowsV2(eligible, prefs, V2_NOW_MS, V2_ADDIS_TODAY);
}

function ids(rows: readonly { id: string }[]): string[] {
  return rows.map((r) => r.id);
}

function scoreOf(id: string, prefs: HomeFeedRankPrefsV2) {
  const row = buildRankingV2Corpus().find((r) => r.id === id)!;
  return scoreHomeFeedRowV2(row, prefs, V2_NOW_MS, V2_ADDIS_TODAY);
}

function emptyCycle(): HomeFeedCycleState {
  return {
    cycleId: 1,
    cursorOffset: 0,
    cycleSeenIds: new Set(),
    authoritativeCount: null,
    replacedThisCycle: false,
  };
}

describe("Ranking V2 — component formulas", () => {
  it("1. new distant event gets announcement exposure", () => {
    const s = scoreOf("e_new_far", EMPTY);
    expect(s.announce_pts).toBe(5);
    expect(s.urgency_pts).toBe(0);
  });

  it("2. announcement boost fades by ~4 days", () => {
    expect(announcePtsV2("hangout", new Date(V2_NOW_MS - 3_600_000).toISOString(), V2_NOW_MS)).toBe(5);
    expect(announcePtsV2("hangout", new Date(V2_NOW_MS - 1.5 * 86_400_000).toISOString(), V2_NOW_MS)).toBe(3);
    expect(announcePtsV2("hangout", new Date(V2_NOW_MS - 3 * 86_400_000).toISOString(), V2_NOW_MS)).toBe(1);
    expect(announcePtsV2("hangout", new Date(V2_NOW_MS - 5 * 86_400_000).toISOString(), V2_NOW_MS)).toBe(0);
  });

  it("3. event highly relevant near date", () => {
    expect(scoreOf("e_today", EMPTY).urgency_pts).toBe(8);
    expect(scoreOf("e_tomorrow", EMPTY).urgency_pts).toBe(7);
    expect(urgencyPtsV2("hangout", "2026-11-26", V2_ADDIS_TODAY)).toBe(3);
  });

  it("4. recurring uses next occurrence", () => {
    expect(scoreOf("e_recurring", EMPTY).urgency_pts).toBe(5);
    expect(scoreOf("e_expired", EMPTY).urgency_pts).toBe(0);
  });

  it("5–6. fresh interested ≈ fresh followed (modest social gap)", () => {
    const follow = scoreOf("p_follow_fresh", MUSIC_SPORTS);
    const interest = scoreOf("p_interest_fresh", MUSIC_SPORTS);
    expect(interest.interest_pts).toBe(5);
    expect(follow.social_pts).toBe(2);
    expect(Math.abs(follow.total - interest.total)).toBeLessThanOrEqual(4);
  });

  it("7. neutral and untagged remain discoverable", () => {
    const out = rank(buildRankingV2Corpus(), MUSIC_SPORTS);
    expect(ids(out)).toContain("p_untagged");
    expect(ids(out)).toContain("p_neutral");
  });

  it("8. one Interested match == three matches (binary)", () => {
    const one = interestPtsV2(["music"], MUSIC_SPORTS);
    const three = interestPtsV2(["music", "sports", "food"], {
      interestedTags: ["music", "sports", "art"],
      excludedTags: [],
    });
    expect(one).toBe(5);
    expect(three).toBe(5);
    expect(countMatchingInterestedTags(["music", "sports", "art"], ["music", "sports", "art"])).toBe(3);
  });

  it("9–10. Not Interested hard-excludes; no later-page reappearance", () => {
    const out = rank(buildRankingV2Corpus(), NO_GAMING);
    expect(ids(out)).not.toContain("p_gaming");
    expect(ids(out)).not.toContain("p_overlap");
    const page2 = out.slice(8);
    expect(ids(page2)).not.toContain("p_gaming");
  });

  it("overlap: excluded overrides interested before rank", () => {
    expect(interestPtsV2(["music", "gaming"], MUSIC_NO_GAMING)).toBe(0);
    expect(ids(rank(buildRankingV2Corpus(), MUSIC_NO_GAMING))).not.toContain("p_overlap");
  });

  it("11. older ordinary posts fall in priority", () => {
    expect(freshnessPtsV2(new Date(V2_NOW_MS - 20 * 86_400_000).toISOString(), V2_NOW_MS)).toBe(0);
    expect(scoreOf("p_mid", EMPTY).freshness_pts).toBe(1);
  });

  it("12. engagement cannot permanently overpower freshness", () => {
    const viral = scoreOf("p_viral_old", MUSIC_SPORTS);
    expect(engagementPtsV2({
      id: "x",
      type: "experience",
      created_at: new Date(V2_NOW_MS).toISOString(),
      next_relevant_day: null,
      rel_rank: 0,
      tags: null,
      like_count: 99999,
      save_count: 99999,
      comment_count: 99999,
      rating_count: 99999,
    })).toBeLessThanOrEqual(3);
    expect(scoreOf("p_interest_fresh", MUSIC_SPORTS).total).toBeGreaterThan(viral.total);
  });

  it("13. admin boost does not enter vertical score (payload preserved separately)", () => {
    expect(adminBoostPtsV2(new Date(V2_NOW_MS).toISOString(), V2_NOW_MS)).toBe(0);
    expect(scoreOf("p_admin_boost", EMPTY).admin_boost_pts).toBe(0);
  });

  it("14. filtered modes are not Default-All", () => {
    expect(isTrueDefaultAllRankContext({})).toBe(true);
    expect(isTrueDefaultAllRankContext({ type: "hangout" })).toBe(false);
    expect(isTrueDefaultAllRankContext({ friendsOnly: true })).toBe(false);
    expect(isTrueDefaultAllRankContext({ search: "jazz" })).toBe(false);
    expect(isTrueDefaultAllRankContext({ tags: ["music"] })).toBe(false);
    expect(
      isTrueDefaultAllRankContext({
        occursOn: "2026-11-21",
        occursTz: "Africa/Addis_Ababa",
      })
    ).toBe(false);
  });

  it("15. pagination globally consistent — no dups / inversion", () => {
    const global = rank(buildRankingV2Corpus(), MUSIC_SPORTS);
    const page1 = global.slice(0, 8);
    const page2 = global.slice(8, 16);
    expect(new Set([...ids(page1), ...ids(page2)]).size).toBe(
      page1.length + page2.length
    );
    if (page2.length) {
      expect(
        compareHomeFeedRowsV2(
          page1[page1.length - 1],
          page2[0],
          MUSIC_SPORTS,
          V2_NOW_MS,
          V2_ADDIS_TODAY
        )
      ).toBeLessThanOrEqual(0);
    }
  });

  it("mix imbalance still surfaces both types", () => {
    expect(summarizeTypeMix(rank(buildManyPostsFewEvents(), EMPTY).slice(0, 12)).hangout).toBeGreaterThan(0);
    expect(summarizeTypeMix(rank(buildManyEventsFewPosts(), EMPTY).slice(0, 12)).experience).toBeGreaterThan(0);
  });
});

describe("Ranking V2 — unseen / refresh (client cycle)", () => {
  it("16. cycling filters already-delivered IDs", () => {
    const corpus = buildRankingV2Corpus().slice(0, 6);
    let state = recordHomeFeedCycleDelivery(emptyCycle(), {
      deliveredItems: corpus.slice(0, 3),
      requestOffset: 0,
      consumedOffset: 3,
      count: 6,
      countIsAuthoritative: true,
    });
    const next = filterUnseenCycleItems(corpus, state.cycleSeenIds);
    expect(ids(next)).toEqual(ids(corpus.slice(3)));
  });

  it("17–18. manual refresh favors unseen when alternatives exist", async () => {
    const all = buildRankingV2Corpus().map((r) => ({ id: r.id, type: r.type }));
    let state = recordHomeFeedCycleDelivery(emptyCycle(), {
      deliveredItems: all.slice(0, 4),
      requestOffset: 0,
      consumedOffset: 4,
      count: all.length,
      countIsAuthoritative: true,
    });
    const result = await buildUnseenHomeReplacementPage({
      pageSize: 4,
      state,
      peekOffset0: async () => ({
        items: all.slice(0, 4),
        consumedOffset: 4,
        count: all.length,
        countIsAuthoritative: true,
      }),
      fetchAtOffset: async (offset, limit) => ({
        items: all.slice(offset, offset + limit),
        consumedOffset: Math.min(limit, Math.max(0, all.length - offset)),
        count: all.length,
        countIsAuthoritative: true,
      }),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const id of ids(all.slice(0, 4))) {
      expect(ids(result.items)).not.toContain(id);
    }
    expect(result.items.length).toBeGreaterThan(0);
  });

  it("19. wrap after exhaustion allows previously seen to return", () => {
    let state = recordHomeFeedCycleDelivery(emptyCycle(), {
      deliveredItems: [{ id: "a" }, { id: "b" }],
      requestOffset: 0,
      consumedOffset: 2,
      count: 2,
      countIsAuthoritative: true,
    });
    state = startNextHomeFeedCycle(state);
    expect(state.cycleSeenIds.size).toBe(0);
    expect(state.cycleId).toBe(2);
    expect(filterUnseenCycleItems([{ id: "a" }], state.cycleSeenIds).map((x) => x.id)).toEqual([
      "a",
    ]);
  });

  it("20. seen tracking is delivery-based (not IO visibility) — documented gap", () => {
    // recordHomeFeedCycleDelivery marks list-selected IDs, not IntersectionObserver hits.
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/lib/homeFeedCycle.ts"),
      "utf8"
    );
    expect(src).toContain("Record IDs actually selected for the vertical list");
    expect(src).not.toContain("IntersectionObserver");
  });

  it("21. ordinary builds keep interest preference loading available", () => {
    const home = fs.readFileSync(
      path.join(process.cwd(), "src/pages/HomePage.tsx"),
      "utf8"
    );
    expect(home).toContain("getMyInterestPreferences");
    expect(home).not.toContain("isHomeInterestPrefsBackendEnabled");
  });

  it("22. preference cache identity changes with interest segments (source)", () => {
    const feed = fs.readFileSync(
      path.join(process.cwd(), "src/api/queries/getPublicFeed.ts"),
      "utf8"
    );
    expect(feed).toMatch(/Interest prefs fold into `filters`/);
  });
});

describe("Ranking V2 — sample outputs", () => {
  it("first 12 / 30 for no prefs and Music+Sports", () => {
    const corpus = buildRankingV2Corpus();
    const noPrefs = rank(corpus, EMPTY);
    expect(noPrefs[0].id).toBe("e_today");
    expect(summarizeTypeMix(noPrefs.slice(0, 12)).hangout).toBeGreaterThan(0);
    const prefs = rank(corpus, MUSIC_SPORTS);
    expect(prefs[0].id).toBe("e_today");
    expect(scoreHomeFeedRowV2(prefs[0], MUSIC_SPORTS, V2_NOW_MS, V2_ADDIS_TODAY).interest_pts).toBe(5);
  });
});

describe("Ranking V2 — local migration artifact contracts", () => {
  const migRel =
    "supabase/migrations/20261223120000_home_feed_ranking_v2_for_you_score.sql";

  it("migration exists, local-only, preserves 14-arg, unified score order", () => {
    const migPath = path.join(process.cwd(), migRel);
    expect(fs.existsSync(migPath)).toBe(true);
    const sql = fs.readFileSync(migPath, "utf8");
    expect(sql).toContain("LOCAL ONLY");
    expect(sql).toContain("DO NOT APPLY");
    expect(sql).toContain("p_interested_tags");
    expect(sql).toContain("p_exclude_tags");
    expect(sql).toContain("p_include_untagged");
    expect(sql).toContain("AS for_you_score");
    expect(sql).toContain("v_default_all");
    expect(sql).toContain("Hard exclusions");
    expect(sql).toContain("c860a7bae03a1f94e40f27003be0e198");
    expect(sql).toContain("ISODOW");
    // Unified score leads Default-All path (not interest_bucket-first only).
    expect(sql).toMatch(/THEN for_you_score/);
    expect(sql).toContain("social_discovery_boosted_at");
    // Vertical score must not add admin boost points.
    expect(sql).not.toMatch(/admin_boost_pts/);
    // Cost opts: no second posts join for scoring; gate recurrence expansion.
    expect(sql).toContain("FROM eligible_base eb");
    expect(sql).toContain("WHEN NOT v_default_all THEN NULL::date");
  });
});
