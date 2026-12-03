/**
 * Discover v4 candidate is_seen is the page-0 sv snapshot.
 * It does not change v2, the cursor, or local seen history.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { __parsePairUpCandidateForTests } from "../../api/services/pairUp";
import { peopleDiscoverV3EnabledFor } from "../featureFlags";

const previous = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20270106120000_discover_v3_unseen_first.sql"
  ),
  "utf8"
).replace(/\r\n/g, "\n");
const next = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20270108120000_discover_v4_candidate_is_seen.sql"
  ),
  "utf8"
).replace(/\r\n/g, "\n");

function sliceBetween(sql: string, start: string, end: string): string {
  const from = sql.indexOf(start);
  const to = sql.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`${start} -> ${end}`);
  return sql.slice(from, to);
}

const v2Start = "IF p_window IS NULL THEN";
const v4Start = "-- Explicit window 0..7. Cursor v=4.";

describe("discover v4 is_seen migration", () => {
  it("keeps the v2 branch byte-identical", () => {
    expect(sliceBetween(next, v2Start, v4Start)).toBe(
      sliceBetween(previous, v2Start, v4Start)
    );
    expect(sliceBetween(next, v2Start, v4Start)).not.toContain("is_seen");
  });

  it("adds is_seen from sv and leaves v4 ranking and cursor unchanged", () => {
    const stripSelect = "  SELECT COALESCE(";
    expect(next.slice(next.indexOf(v4Start), next.lastIndexOf(stripSelect))).toBe(
      previous.slice(
        previous.indexOf(v4Start),
        previous.lastIndexOf(stripSelect)
      )
    );
    const v4 = next.slice(next.indexOf(v4Start));
    expect(v4).toContain(
      "'is_seen', COALESCE((elem ->> 'sv')::integer, 0) = 1"
    );
    expect(v4).toContain(
      "elem - 'interested' - 'creator_rn' - 'rel' - 'tg' - 'ft' - 'sv'"
    );
    expect(v4).toContain("r.sv ASC");
    expect(v4).toContain("'sv', (v_last ->> 'sv')::integer");
    expect(v4).toContain("interval '14 days'");
    expect(v4).toContain("people_deck_seen");
    const cursor = sliceBetween(
      v4,
      "jsonb_build_object(",
      ")::text"
    );
    expect(cursor).toContain("'v', 4");
    expect(cursor).toContain("'ao', v_as_of");
    expect(cursor).not.toContain("is_seen");
    expect(v4).not.toContain("'email'");
    expect(v4).not.toContain("profile_open");
    expect(next).toContain("SECURITY DEFINER");
    expect(next).toContain("SET search_path TO public, pg_temp");
    expect(next).toContain(
      "GRANT EXECUTE ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date, integer)"
    );
    expect(next).toContain("TO authenticated");
    expect(next).toContain("FROM PUBLIC, anon");
  });
});

describe("parsePairUpCandidate is_seen", () => {
  const base = {
    opportunity_id: "opp-1",
    source_post_id: "post-1",
    creator_id: "user-1",
    profile_id: "profile-1",
  };

  it("keeps a boolean snapshot and does not invent one", () => {
    expect(__parsePairUpCandidateForTests({ ...base, is_seen: true })?.is_seen).toBe(
      true
    );
    expect(__parsePairUpCandidateForTests({ ...base, is_seen: false })?.is_seen).toBe(
      false
    );
    expect(__parsePairUpCandidateForTests(base)?.is_seen).toBeNull();
    expect(
      __parsePairUpCandidateForTests({ ...base, is_seen: 1, sv: 1 })?.is_seen
    ).toBeNull();
    expect(__parsePairUpCandidateForTests(base)?.creator_id).toBe("user-1");
    expect(__parsePairUpCandidateForTests(base)?.profile_id).toBe("profile-1");
  });

  it("does not derive is_seen from local seen history", () => {
    const parser = readFileSync(
      resolve(process.cwd(), "src/api/services/pairUp.ts"),
      "utf8"
    );
    const fn = parser.slice(
      parser.indexOf("function parseCandidate"),
      parser.indexOf("export async function listPairUpCandidates")
    );
    expect(fn).toContain("parseOptionalBoolean(row.is_seen)");
    expect(fn).not.toContain("people_deck_seen");
    expect(fn).not.toContain("partitionOpportunityIdsUnseenFirst");
    expect(
      peopleDiscoverV3EnabledFor({
        dev: false,
        mode: "production",
        localOptIn: "1",
      })
    ).toBe(false);
    const overlay = readFileSync(
      resolve(process.cwd(), "src/pages/people/MatchDeckOverlay.tsx"),
      "utf8"
    );
    expect(overlay).not.toContain("is_seen");
    const plans = readFileSync(
      resolve(process.cwd(), "src/pages/people/OpenPlanDeckBody.tsx"),
      "utf8"
    );
    expect(plans).not.toContain("is_seen");
    const groups = readFileSync(
      resolve(process.cwd(), "src/pages/people/GroupUpDeckBody.tsx"),
      "utf8"
    );
    expect(groups).not.toContain("is_seen");
  });
});
