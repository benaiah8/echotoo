/**
 * Local fixtures for Home Feed Ranking V2 simulations.
 * Addis “today” fixed at 2026-11-21 for determinism.
 */

import type { HomeFeedRankRowV2 } from "./homeFeedRankingV2";

export const V2_ADDIS_TODAY = "2026-11-21";
export const V2_NOW_MS = Date.parse("2026-11-21T12:00:00.000Z");

function hoursAgo(h: number): string {
  return new Date(V2_NOW_MS - h * 3_600_000).toISOString();
}

function daysAgo(d: number): string {
  return new Date(V2_NOW_MS - d * 86_400_000).toISOString();
}

function addDays(isoDay: string, n: number): string {
  const t = Date.parse(`${isoDay}T00:00:00Z`) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Core corpus covering scenarios 1–18. */
export function buildRankingV2Corpus(): HomeFeedRankRowV2[] {
  const today = V2_ADDIS_TODAY;
  return [
    // 6: New event next month (announce still hot)
    {
      id: "e_new_far",
      type: "hangout",
      created_at: hoursAgo(6),
      next_relevant_day: addDays(today, 30),
      rel_rank: 0,
      tags: ["music"],
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // Same event later in lifecycle (approaching 7d) — separate id for sim
    {
      id: "e_approaching",
      type: "hangout",
      created_at: daysAgo(20),
      next_relevant_day: addDays(today, 5),
      rel_rank: 0,
      tags: ["music"],
      like_count: 2,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // 8: Tomorrow
    {
      id: "e_tomorrow",
      type: "hangout",
      created_at: daysAgo(10),
      next_relevant_day: addDays(today, 1),
      rel_rank: 0,
      tags: ["sports"],
      like_count: 1,
      save_count: 0,
      comment_count: 1,
      rating_count: 0,
    },
    // Today urgency
    {
      id: "e_today",
      type: "hangout",
      created_at: daysAgo(4),
      next_relevant_day: today,
      rel_rank: 2,
      tags: ["music"],
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // 9: Expired — still in fixture for eligibility sims (scorer gives 0 urgency)
    {
      id: "e_expired",
      type: "hangout",
      created_at: daysAgo(40),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["music"],
      like_count: 50,
      save_count: 10,
      comment_count: 5,
      rating_count: 0,
    },
    // Recurring: next occurrence in 2 days
    {
      id: "e_recurring",
      type: "hangout",
      created_at: daysAgo(60),
      next_relevant_day: addDays(today, 2),
      rel_rank: 0,
      tags: ["sports"],
      like_count: 3,
      save_count: 1,
      comment_count: 0,
      rating_count: 0,
    },
    // Fresh followed post
    {
      id: "p_follow_fresh",
      type: "experience",
      created_at: hoursAgo(3),
      next_relevant_day: null,
      rel_rank: 2,
      tags: ["food"],
      like_count: 1,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // Fresh friend post
    {
      id: "p_friend_fresh",
      type: "experience",
      created_at: hoursAgo(5),
      next_relevant_day: null,
      rel_rank: 1,
      tags: null,
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // Fresh stranger matching Music interest
    {
      id: "p_interest_fresh",
      type: "experience",
      created_at: hoursAgo(4),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["music"],
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // Fresh gaming (Not Interested for scenario 3)
    {
      id: "p_gaming",
      type: "experience",
      created_at: hoursAgo(2),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["gaming"],
      like_count: 4,
      save_count: 1,
      comment_count: 0,
      rating_count: 2,
    },
    // Overlap: music (interested) + gaming (excluded)
    {
      id: "p_overlap",
      type: "experience",
      created_at: hoursAgo(8),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["music", "gaming"],
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // Untagged neutral
    {
      id: "p_untagged",
      type: "experience",
      created_at: hoursAgo(10),
      next_relevant_day: null,
      rel_rank: 0,
      tags: null,
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    // Neutral-tagged
    {
      id: "p_neutral",
      type: "experience",
      created_at: daysAgo(2),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["food"],
      like_count: 1,
      save_count: 0,
      comment_count: 0,
      rating_count: 1,
    },
    // Older highly engaged
    {
      id: "p_viral_old",
      type: "experience",
      created_at: daysAgo(45),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["music"],
      like_count: 500,
      save_count: 200,
      comment_count: 80,
      rating_count: 40,
    },
    // Mid-age ordinary
    {
      id: "p_mid",
      type: "experience",
      created_at: daysAgo(8),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["sports"],
      like_count: 5,
      save_count: 2,
      comment_count: 1,
      rating_count: 0,
    },
    // Admin social discovery boost
    {
      id: "p_admin_boost",
      type: "experience",
      created_at: daysAgo(5),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["food"],
      like_count: 2,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
      social_discovery_boosted_at: hoursAgo(12),
    },
    // Already seen in cycle
    {
      id: "p_seen",
      type: "experience",
      created_at: hoursAgo(1),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["music"],
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
      seen_in_cycle: true,
    },
    // Extra posts for mix scenarios
    {
      id: "p_extra_a",
      type: "experience",
      created_at: daysAgo(1),
      next_relevant_day: null,
      rel_rank: 0,
      tags: ["art"],
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    {
      id: "p_extra_b",
      type: "experience",
      created_at: daysAgo(3),
      next_relevant_day: null,
      rel_rank: 2,
      tags: null,
      like_count: 3,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
    {
      id: "e_week_edge",
      type: "hangout",
      created_at: daysAgo(15),
      next_relevant_day: addDays(today, 6),
      rel_rank: 0,
      tags: null,
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    },
  ];
}

/** Many posts / few events corpus. */
export function buildManyPostsFewEvents(): HomeFeedRankRowV2[] {
  const base = buildRankingV2Corpus().filter(
    (r) => r.type === "experience" || r.id === "e_tomorrow" || r.id === "e_today"
  );
  const extras: HomeFeedRankRowV2[] = [];
  for (let i = 0; i < 20; i++) {
    extras.push({
      id: `p_bulk_${i}`,
      type: "experience",
      created_at: daysAgo(i * 0.4),
      next_relevant_day: null,
      rel_rank: 0,
      tags: i % 3 === 0 ? ["music"] : i % 3 === 1 ? ["food"] : null,
      like_count: i,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    });
  }
  return [...base, ...extras];
}

/** Many events / few posts corpus. */
export function buildManyEventsFewPosts(): HomeFeedRankRowV2[] {
  const posts = buildRankingV2Corpus().filter(
    (r) => r.id === "p_follow_fresh" || r.id === "p_interest_fresh"
  );
  const events: HomeFeedRankRowV2[] = [];
  for (let i = 0; i < 18; i++) {
    events.push({
      id: `e_bulk_${i}`,
      type: "hangout",
      created_at: daysAgo(i + 1),
      next_relevant_day:
        i < 10 ? addDays(V2_ADDIS_TODAY, i % 7) : addDays(V2_ADDIS_TODAY, 14 + i),
      rel_rank: 0,
      tags: i % 2 === 0 ? ["sports"] : ["music"],
      like_count: 0,
      save_count: 0,
      comment_count: 0,
      rating_count: 0,
    });
  }
  return [...posts, ...events];
}

export function eligibleForDiscovery(
  rows: readonly HomeFeedRankRowV2[],
  excludedTags: readonly string[],
  mode: "hard_exclude" | "demote"
): HomeFeedRankRowV2[] {
  if (mode === "demote") return [...rows];
  if (!excludedTags.length) return [...rows];
  const ex = new Set(excludedTags.map((t) => t.trim().toLowerCase()));
  return rows.filter((r) => {
    const tags = (r.tags ?? []).map((t) => t.trim().toLowerCase());
    return !tags.some((t) => ex.has(t));
  });
}
