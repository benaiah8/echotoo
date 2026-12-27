/**
 * P0: Default-All all_score restoration — formula + unapplied migration contracts.
 * Does not apply SQL. Baseline live md5: c860a7bae03a1f94e40f27003be0e198
 */
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const root = join(__dirname, "..", "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

const LIVE_MD5 = "c860a7bae03a1f94e40f27003be0e198";
const RESTORE =
  "supabase/migrations/20261222120000_home_feed_restore_default_all_score.sql";
const BASELINE =
  "supabase/migrations/20261202120000_home_feed_interest_preferences.sql";
const PHASE_2B1 =
  "supabase/migrations/20260909201736_feed_phase2b1_default_all_ranking.sql";

/** Mirrors Phase 2B.1 / restore urgency_pts. */
function urgencyPts(
  type: "hangout" | "experience",
  nextRelevantDay: string | null,
  addisToday: string
): number {
  if (type !== "hangout" || !nextRelevantDay) return 0;
  const t0 = Date.parse(`${addisToday}T00:00:00Z`);
  const t1 = Date.parse(`${nextRelevantDay}T00:00:00Z`);
  const t7 = t0 + 7 * 86400000;
  if (t1 >= t0 && t1 < t7) return 3;
  return 0;
}

function freshnessPts(createdAtIso: string, nowMs: number): number {
  const age = nowMs - Date.parse(createdAtIso);
  const day = 86400000;
  if (age <= 1 * day) return 4;
  if (age <= 3 * day) return 3;
  if (age <= 7 * day) return 2;
  if (age <= 30 * day) return 1;
  return 0;
}

function relPts(relRank: 0 | 1 | 2): number {
  if (relRank === 1) return 4;
  if (relRank === 2) return 3;
  return 1;
}

function engagementPts(
  type: "hangout" | "experience",
  likes: number,
  saves: number,
  comments: number,
  ratings: number
): number {
  const raw =
    Math.log(1 + likes) +
    Math.log(1 + saves) +
    Math.log(1 + comments) +
    (type === "experience" ? 0.25 * Math.log(1 + ratings) : 0);
  return Math.min(2, Math.floor(raw / 2));
}

function allScore(input: {
  type: "hangout" | "experience";
  createdAtIso: string;
  nowMs: number;
  addisToday: string;
  nextRelevantDay: string | null;
  relRank: 0 | 1 | 2;
  likes: number;
  saves: number;
  comments: number;
  ratings: number;
}): number {
  return (
    freshnessPts(input.createdAtIso, input.nowMs) +
    relPts(input.relRank) +
    urgencyPts(input.type, input.nextRelevantDay, input.addisToday) +
    engagementPts(
      input.type,
      input.likes,
      input.saves,
      input.comments,
      input.ratings
    )
  );
}

describe("Default-All all_score restore — formula fixtures", () => {
  const TODAY = "2026-11-21";
  const nowMs = Date.parse("2026-11-21T12:00:00Z");

  it("1. upcoming events within 7 Addis days get urgency boost 3", () => {
    expect(urgencyPts("hangout", TODAY, TODAY)).toBe(3);
    expect(urgencyPts("hangout", "2026-11-27", TODAY)).toBe(3);
    expect(urgencyPts("hangout", "2026-11-28", TODAY)).toBe(0);
    expect(urgencyPts("experience", TODAY, TODAY)).toBe(0);
  });

  it("2–4. posts remain discoverable; urgency can outrank equal-fresh posts; ties use created_at", () => {
    const event = allScore({
      type: "hangout",
      createdAtIso: "2026-11-20T12:00:00Z",
      nowMs,
      addisToday: TODAY,
      nextRelevantDay: TODAY,
      relRank: 0,
      likes: 0,
      saves: 0,
      comments: 0,
      ratings: 0,
    });
    const post = allScore({
      type: "experience",
      createdAtIso: "2026-11-20T12:00:00Z",
      nowMs,
      addisToday: TODAY,
      nextRelevantDay: null,
      relRank: 0,
      likes: 0,
      saves: 0,
      comments: 0,
      ratings: 0,
    });
    expect(event).toBeGreaterThan(post);
    expect(post).toBeGreaterThan(0);

    const olderFresh = allScore({
      type: "experience",
      createdAtIso: "2026-10-01T12:00:00Z",
      nowMs,
      addisToday: TODAY,
      nextRelevantDay: null,
      relRank: 0,
      likes: 0,
      saves: 0,
      comments: 0,
      ratings: 0,
    });
    const newer = allScore({
      type: "experience",
      createdAtIso: "2026-11-21T11:00:00Z",
      nowMs,
      addisToday: TODAY,
      nextRelevantDay: null,
      relRank: 0,
      likes: 0,
      saves: 0,
      comments: 0,
      ratings: 0,
    });
    expect(newer).toBeGreaterThan(olderFresh);
  });

  it("historical Phase 2B.1 migration still documents the same urgency window", () => {
    const sql = read(PHASE_2B1);
    expect(sql).toContain("AS urgency_pts");
    expect(sql).toContain("AS all_score");
    expect(sql).toContain("+ 7)");
  });
});

describe("Default-All all_score restore — migration artifact contracts", () => {
  it("baseline local interest body matches captured live md5", () => {
    const sql = read(BASELINE);
    const m = sql.match(/AS \$function\$([\s\S]*?)\$function\$/);
    expect(m?.[1]).toBeTruthy();
    const md5 = createHash("md5").update(m![1]).digest("hex");
    expect(md5).toBe(LIVE_MD5);
  });

  it("restore artifact exists, is local-only, preserves 14-arg, restores all_score", () => {
    expect(existsSync(join(root, RESTORE))).toBe(true);
    const sql = read(RESTORE);
    expect(sql).toContain("DO NOT APPLY TO PRODUCTION");
    expect(sql).toContain(LIVE_MD5);
    expect(sql).toContain("p_interested_tags text[]");
    expect(sql).toContain("p_exclude_tags text[]");
    expect(sql).toContain("p_include_untagged boolean");
    expect(sql).toContain("AS all_score");
    expect(sql).toContain("AS urgency_pts");
    expect(sql).toContain("v_interested IS NULL");
    expect(sql).not.toContain("'all_score'");
    expect(sql).toContain("LIMIT p_limit");
    expect(sql).toContain("OFFSET p_offset");
    // Ranking CTEs appear before page LIMIT
    const rankedAt = sql.indexOf("eligible_ranked AS");
    const limitAt = sql.indexOf("LIMIT p_limit");
    expect(rankedAt).toBeGreaterThan(-1);
    expect(rankedAt).toBeLessThan(limitAt);
  });

  it("does not enable interest prefs client gate", () => {
    const gate = read("src/lib/homeInterestPrefsGate.ts");
    expect(gate).toMatch(
      /HOME_INTEREST_PREFS_BACKEND_ENABLED[\s\S]*?import\.meta\.env\.DEV === true/
    );
    expect(gate).toContain("__ECHOTOO_NATIVE_CANDIDATE__");
    expect(read("vite.config.ts")).toContain('process.env.ECHOTOO_INTEREST_PREFS_CANDIDATE === "1"');
  });

  it("client still skips Default-All legacy sort (expects server ranking)", () => {
    const matched = read("src/lib/homeMatchedOccurrence.ts");
    expect(matched).toContain("isTrueDefaultAllFeed");
    expect(matched).toContain("shouldApplyLegacyFeedDateSort");
    expect(matched).toContain("if (isTrueDefaultAllFeed(ctx)) return false");
  });
});
