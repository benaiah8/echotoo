import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const phase1 = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261128120000_people_list_search_and_date_filters.sql"),
  "utf8"
);
const rotation = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261129120000_discover_creator_rotation.sql"),
  "utf8"
);

describe("Discover creator rotation migration", () => {
  it("does not rewrite the unapplied Phase 1 migration", () => {
    expect(phase1).not.toContain("creator_rn");
    expect(phase1).toContain("ORDER BY u.interested DESC, u.created_at DESC, u.id DESC");
  });

  it("rotates inside interest buckets and versions the cursor", () => {
    expect(rotation).toContain("to_regprocedure");
    expect(rotation).toContain("PARTITION BY e.interested, e.creator_id");
    expect(rotation).toContain("ORDER BY e.created_at DESC, e.id DESC");
    expect(rotation).toContain("r.creator_rn > v_cursor_r");
    expect(rotation).toContain("'v', 2");
    expect(rotation).toContain("v_cursor_v IS DISTINCT FROM 2");
    expect(rotation).toContain("people_profile_name_matches");
    expect(rotation).toContain("people_post_occurs_in_addis_range");
    expect(rotation).toContain("users_are_blocked_pair");
    expect(rotation).toContain("p2p_discover_enabled");
    expect(rotation).toContain("elem - 'interested' - 'creator_rn'");
    expect(rotation).not.toContain("ORDER BY u.interested DESC, u.created_at DESC, u.id DESC");
  });
});
