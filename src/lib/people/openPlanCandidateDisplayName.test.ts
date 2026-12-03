/**
 * Plans creator display name: browse contract only.
 * Request anonymity, private-account eligibility, and deck scrolling stay put.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { __parseOpenPlanCandidateForTests } from "../../api/services/openPlans";

const srcRoot = join(__dirname, "../..");
const repoRoot = join(__dirname, "../../..");

function read(rel: string): string {
  const base = rel.startsWith("supabase/") ? repoRoot : srcRoot;
  return readFileSync(join(base, rel), "utf8");
}

const baseRow = {
  opportunity_id: "o1",
  source_post_id: "p1",
  description: null,
  occurs_at: "2026-10-12T12:00:00.000Z",
  discoverable_until: "2026-10-12T12:00:00.000Z",
  created_at: "2026-09-01T00:00:00.000Z",
  avatar_url: null,
  profile_photos: [],
  echo_preset: null,
  bio: null,
  source_caption: null,
  source_type: "experience",
  my_request_status: null,
};

describe("parseOpenPlanCandidate display_name", () => {
  it("keeps a trimmed public name", () => {
    const parsed = __parseOpenPlanCandidateForTests({
      ...baseRow,
      display_name: "  Ada  ",
    });
    expect(parsed?.display_name).toBe("Ada");
  });

  it("stores null for a missing or blank name", () => {
    expect(
      __parseOpenPlanCandidateForTests(baseRow)?.display_name
    ).toBeNull();
    expect(
      __parseOpenPlanCandidateForTests({ ...baseRow, display_name: "  " })
        ?.display_name
    ).toBeNull();
    expect(
      __parseOpenPlanCandidateForTests({ ...baseRow, display_name: 12 })
        ?.display_name
    ).toBeNull();
  });

  it("drops restricted identity fields", () => {
    const parsed = __parseOpenPlanCandidateForTests({
      ...baseRow,
      display_name: "Ada",
      username: "ada",
      profile_id: "profile-1",
      creator_id: "user-1",
      email: "ada@example.com",
      phone: "+251911000000",
      profile_open_key: "key",
    });
    expect(parsed?.display_name).toBe("Ada");
    expect(parsed && "username" in parsed).toBe(false);
    expect(parsed && "profile_id" in parsed).toBe(false);
    expect(parsed && "creator_id" in parsed).toBe(false);
    expect(parsed && "email" in parsed).toBe(false);
    expect(parsed && "phone" in parsed).toBe(false);
    expect(parsed && "profile_open_key" in parsed).toBe(false);
  });
});

describe("list_open_plan_candidates display_name SQL", () => {
  const sql = read(
    "supabase/migrations/20270107120000_open_plan_candidate_display_name.sql"
  );
  const eligibility = read(
    "supabase/migrations/20261117120000_open_plan_group_up_hide_expired_sources.sql"
  );

  it("adds display_name for the same eligible public profile", () => {
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.list_open_plan_candidates("
    );
    expect(sql).toContain("p_limit integer DEFAULT 20");
    expect(sql).toContain("p_cursor text DEFAULT NULL");
    expect(sql).toContain("p_occurs_from date DEFAULT NULL");
    expect(sql).toContain("p_occurs_to date DEFAULT NULL");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path TO public, pg_temp");
    expect(sql).toContain("pr.display_name");
    expect(sql).toContain("'display_name', t.display_name");
    expect(sql).toContain("public.open_plan_source_is_eligible(o.source_post_id)");
    expect(sql).toContain("pr.deleted_at IS NULL");
    expect(eligibility).toContain(
      "COALESCE(author_profile.is_private, false) = false"
    );
    expect(eligibility).toContain("p.visibility = 'public'");
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.list_open_plan_candidates(integer, text, date, date)"
    );
    expect(sql).toContain("TO authenticated");
    expect(sql).toContain("FROM PUBLIC, anon");
  });

  it("does not expose navigation or contact identity", () => {
    const payloadStart = sql.indexOf("'opportunity_id', t.id");
    const payload = sql.slice(
      payloadStart,
      sql.indexOf("'my_request_status', t.my_request_status", payloadStart)
    );
    expect(payload).toContain("'display_name', t.display_name");
    expect(payload).not.toContain("username");
    expect(payload).not.toContain("creator_id");
    expect(payload).not.toContain("profile_id");
    expect(payload).not.toContain("email");
    expect(payload).not.toContain("phone");
    expect(payload).not.toContain("profile_open");
    expect(sql).not.toContain("request_open_plan");
    expect(sql).not.toContain("identity_visible_to_host");
  });
});

describe("Plans name presentation leaves request and scroll behavior", () => {
  const body = read("pages/people/OpenPlanDeckBody.tsx");
  const card = read("components/people/PeopleOpenPlanFeedCard.tsx");

  it("keeps the request payload and composer snapshot nameless", () => {
    const request = body.slice(body.indexOf("requestOpenPlan(id"));
    expect(request).toContain("identityVisibleToHost: true");
    expect(request.slice(0, request.indexOf("note: options.note"))).not.toContain(
      "display_name"
    );
    expect(body).toContain("composerIdentityFor");
    expect(body).toContain("openPlanComposerIdentitySource");
    expect(body).toContain("identitySource={identitySourceFor(row)}");
    expect(card).not.toContain("onOpenProfile");
    expect(card).toContain("showName={creatorName.length > 0}");
  });

  it("does not change Plans scrolling or Events profile navigation", () => {
    expect(body).toContain("stabilizePlanOrder");
    expect(body).not.toContain("pruneActiveOrderedIds");
    expect(body).toContain("selectPlanMountRange");
    const events = read("components/people/PeopleDiscoverPersonRow.tsx");
    expect(events).toContain("onOpenProfile={onOpenProfile}");
    expect(events).not.toContain("PeopleOpenPlanFeedCard");
    const groups = read("pages/people/GroupUpDeckBody.tsx");
    expect(groups).toContain("display_name: null");
    expect(groups).not.toContain("PeopleOpenPlanFeedCard");
  });
});
