/**
 * Home Feed Ranking V2 — Event-first For You (true Default-All only).
 *
 * Pure client contract + fixtures. Production SQL (if approved later) must
 * graft onto the verified live 14-arg feed RPC.
 *
 * Live baseline (read-only recheck):
 *   prosrc_md5 c860a7bae03a1f94e40f27003be0e198
 *
 * Contract (product-final for initial production):
 * - Unified for_you_score leads Default-All (not interest_bucket).
 * - Interested match is binary (+interest_pts once).
 * - Not Interested is hard-excluded before pagination (no last-resort).
 * - Admin social_discovery_boosted_at stays payload-only (no vertical score).
 * - Seen/unseen is client cycle state; not part of SQL score.
 */

export type FeedRankPostType = "hangout" | "experience";

/** 0 = none/self, 1 = friends (mutual), 2 = following */
export type RelRank = 0 | 1 | 2;

export type HomeFeedRankRowV2 = {
  id: string;
  type: FeedRankPostType;
  created_at: string;
  /** Next eligible Addis calendar day, or null */
  next_relevant_day: string | null;
  rel_rank: RelRank;
  tags: string[] | null;
  like_count: number;
  save_count: number;
  comment_count: number;
  rating_count: number;
  /** Payload only — not used in vertical for_you_score */
  social_discovery_boosted_at?: string | null;
  /** Client cycle: already delivered to the vertical list this cycle */
  seen_in_cycle?: boolean;
};

export type HomeFeedRankPrefsV2 = {
  interestedTags: readonly string[];
  excludedTags: readonly string[];
};

export type HomeFeedRankScoreBreakdownV2 = {
  announce_pts: number;
  urgency_pts: number;
  freshness_pts: number;
  interest_pts: number;
  social_pts: number;
  engagement_pts: number;
  /** Always 0 in V2 vertical score (admin boost is People/payload scope). */
  admin_boost_pts: number;
  seen_penalty: number;
  total: number;
};

const DAY_MS = 86_400_000;

function addDays(isoDay: string, n: number): string {
  const t = Date.parse(`${isoDay}T00:00:00Z`) + n * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

function daysBetween(aIsoDay: string, bIsoDay: string): number {
  return Math.round(
    (Date.parse(`${bIsoDay}T00:00:00Z`) - Date.parse(`${aIsoDay}T00:00:00Z`)) /
      DAY_MS
  );
}

function ageDays(createdAtIso: string, nowMs: number): number {
  return Math.max(0, (nowMs - Date.parse(createdAtIso)) / DAY_MS);
}

function normTag(t: string): string {
  return t.trim().toLowerCase().replace(/^#+/, "");
}

function tagSet(tags: string[] | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const t of tags ?? []) {
    const n = normTag(t);
    if (n) out.add(n);
  }
  return out;
}

export function overlapsInterestTags(
  tags: string[] | null | undefined,
  prefs: readonly string[]
): boolean {
  if (!prefs.length) return false;
  const set = tagSet(tags);
  for (const p of prefs) {
    if (set.has(normTag(p))) return true;
  }
  return false;
}

/** Count matching Interested tags (for tests — score must not use this). */
export function countMatchingInterestedTags(
  tags: string[] | null | undefined,
  interested: readonly string[]
): number {
  if (!interested.length) return 0;
  const prefs = new Set(interested.map(normTag));
  let n = 0;
  for (const t of tagSet(tags)) {
    if (prefs.has(t)) n++;
  }
  return n;
}

/**
 * New event announcement: strong for ~1 day, fades by day 4.
 * Applies to hangouts regardless of how far the occurrence is.
 */
export function announcePtsV2(
  type: FeedRankPostType,
  createdAtIso: string,
  nowMs: number
): number {
  if (type !== "hangout") return 0;
  const age = ageDays(createdAtIso, nowMs);
  if (age < 1) return 5;
  if (age < 2) return 3;
  if (age < 4) return 1;
  return 0;
}

/**
 * Upcoming occurrence urgency within 7 Addis days.
 * Strongest today/tomorrow, still meaningful through day 6.
 */
export function urgencyPtsV2(
  type: FeedRankPostType,
  nextRelevantDay: string | null,
  addisToday: string
): number {
  if (type !== "hangout" || !nextRelevantDay) return 0;
  if (nextRelevantDay < addisToday) return 0;
  if (nextRelevantDay >= addDays(addisToday, 7)) return 0;
  const d = daysBetween(addisToday, nextRelevantDay);
  if (d <= 0) return 8;
  if (d === 1) return 7;
  if (d <= 3) return 5;
  return 3;
}

/** Ordinary + event freshness: strong first days, gradual fade ~14 days. */
export function freshnessPtsV2(createdAtIso: string, nowMs: number): number {
  const age = ageDays(createdAtIso, nowMs);
  if (age < 1) return 6;
  if (age < 3) return 5;
  if (age < 7) return 3;
  if (age < 14) return 1;
  return 0;
}

/**
 * Binary Interested boost. Excluded posts must be hard-removed before ranking
 * (this returns 0 if somehow still present).
 */
export function interestPtsV2(
  tags: string[] | null | undefined,
  prefs: HomeFeedRankPrefsV2
): number {
  if (overlapsInterestTags(tags, prefs.excludedTags)) return 0;
  if (overlapsInterestTags(tags, prefs.interestedTags)) return 5;
  return 0;
}

/** Modest social boost; friends slightly above following. */
export function socialPtsV2(relRank: RelRank): number {
  if (relRank === 1) return 3;
  if (relRank === 2) return 2;
  return 0;
}

/** Bounded engagement so old viral posts cannot lock the top. */
export function engagementPtsV2(row: HomeFeedRankRowV2): number {
  const raw =
    Math.log(1 + row.like_count) +
    Math.log(1 + row.save_count) +
    Math.log(1 + row.comment_count) +
    (row.type === "experience"
      ? 0.25 * Math.log(1 + row.rating_count)
      : 0);
  return Math.min(3, Math.floor(raw / 2));
}

/**
 * Admin social-discovery boost is payload / People-rail scope.
 * Vertical Default-All score intentionally returns 0.
 */
export function adminBoostPtsV2(
  _boostedAt: string | null | undefined,
  _nowMs: number
): number {
  return 0;
}

export function scoreHomeFeedRowV2(
  row: HomeFeedRankRowV2,
  prefs: HomeFeedRankPrefsV2,
  nowMs: number,
  addisToday: string
): HomeFeedRankScoreBreakdownV2 {
  const interest_pts = interestPtsV2(row.tags, prefs);
  const seen_penalty = row.seen_in_cycle ? 20 : 0;
  const announce_pts = announcePtsV2(row.type, row.created_at, nowMs);
  const urgency_pts = urgencyPtsV2(
    row.type,
    row.next_relevant_day,
    addisToday
  );
  const freshness_pts = freshnessPtsV2(row.created_at, nowMs);
  const social_pts = socialPtsV2(row.rel_rank);
  const engagement_pts = engagementPtsV2(row);
  const admin_boost_pts = adminBoostPtsV2(
    row.social_discovery_boosted_at,
    nowMs
  );
  const total =
    announce_pts +
    urgency_pts +
    freshness_pts +
    interest_pts +
    social_pts +
    engagement_pts +
    admin_boost_pts -
    seen_penalty;
  return {
    announce_pts,
    urgency_pts,
    freshness_pts,
    interest_pts,
    social_pts,
    engagement_pts,
    admin_boost_pts,
    seen_penalty,
    total,
  };
}

/** Unified Default-All compare: score first, then created_at, then id. */
export function compareHomeFeedRowsV2(
  a: HomeFeedRankRowV2,
  b: HomeFeedRankRowV2,
  prefs: HomeFeedRankPrefsV2,
  nowMs: number,
  addisToday: string
): number {
  const sa = scoreHomeFeedRowV2(a, prefs, nowMs, addisToday).total;
  const sb = scoreHomeFeedRowV2(b, prefs, nowMs, addisToday).total;
  if (sa !== sb) return sb - sa;
  const created = b.created_at.localeCompare(a.created_at);
  if (created !== 0) return created;
  return b.id.localeCompare(a.id);
}

export function rankHomeFeedRowsV2(
  rows: readonly HomeFeedRankRowV2[],
  prefs: HomeFeedRankPrefsV2,
  nowMs: number,
  addisToday: string
): HomeFeedRankRowV2[] {
  return [...rows].sort((a, b) =>
    compareHomeFeedRowsV2(a, b, prefs, nowMs, addisToday)
  );
}

export function summarizeTypeMix(
  rows: readonly HomeFeedRankRowV2[]
): { hangout: number; experience: number } {
  let hangout = 0;
  let experience = 0;
  for (const r of rows) {
    if (r.type === "hangout") hangout++;
    else experience++;
  }
  return { hangout, experience };
}

/** True Default-All gate (mirrors server / client contracts). */
export function isTrueDefaultAllRankContext(ctx: {
  type?: string | null;
  friendsOnly?: boolean;
  search?: string | null;
  tags?: readonly string[] | null;
  occursFrom?: string | null;
  occursTo?: string | null;
  occursOn?: string | null;
  occursTz?: string | null;
}): boolean {
  if (ctx.type) return false;
  if (ctx.friendsOnly) return false;
  if (ctx.search && ctx.search.trim() !== "") return false;
  if (ctx.tags && ctx.tags.length > 0) return false;
  const range =
    ctx.occursFrom != null && ctx.occursTo != null && ctx.occursTz != null;
  const day = ctx.occursOn != null && ctx.occursTz != null;
  if (range || day) return false;
  return true;
}
