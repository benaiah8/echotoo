import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  "supabase/migrations/20270113120000_geographic_content_publishing.sql",
  "utf8"
);
const client = readFileSync("src/lib/contentLocation.ts", "utf8");
const insertPost = readFileSync("src/api/services/posts.ts", "utf8");
const transfer = readFileSync(
  "supabase/migrations/20260625120000_admin_transfer_post_ownership.sql",
  "utf8"
);
const draftPublish = readFileSync(
  "supabase/migrations/20270115120000_publish_draft_with_its_place.sql",
  "utf8"
);
const authorTransferGuard = readFileSync(
  "supabase/migrations/20270115121000_discovery_guard_author_transfer.sql",
  "utf8"
);
const publishFlow = readFileSync("src/lib/createFlowPublish.ts", "utf8");
const profileSearch = readFileSync("src/api/queries/searchProfiles.ts", "utf8");

describe("geographic content publishing contract", () => {
  it("derives discovery fields from geo_places and keeps international publication closed", () => {
    expect(sql).toContain("SELECT false");
    expect(sql).toContain("FROM public.geo_places g");
    expect(sql).toContain("discovery_pool = 'verified'");
    expect(sql).toContain("international publishing is not active");
    expect(sql).toContain("discovery fields are server-managed");
    expect(sql).toContain("discovery_write_guard");
    expect(sql).not.toContain("echotoo.discovery_write");
    expect(sql).not.toMatch(/p_country|p_latitude|p_timezone|p_label/i);
  });

  it("audits managed publishing cities without moving posts", () => {
    const body = sql.slice(sql.indexOf("FUNCTION public.set_managed_publishing_city"));
    expect(body).toContain("'set_publishing_city'");
    expect(body).toContain("public.is_report_reviewer()");
    expect(body).not.toContain("is_report_reviewer(v_actor)");
    expect(body).not.toContain("UPDATE public.posts");
  });

  it("does not send discovery fields while the publishing RPC flag is false", () => {
    expect(client).toContain(
      "GEOGRAPHIC_PUBLISHING_RPC_ENABLED = GEOGRAPHIC_PRIVATE_CLIENT_ENABLED"
    );
    expect(client).toContain('reason: "disabled"');
    expect(client).toContain("if (developmentGeographicWriteBlocked()) return selectedDatesIso;");
    expect(client).toContain("get_managed_publishing_city");
    expect(insertPost).not.toContain("discovery_place_id");
    expect(transfer).not.toContain("discovery_place_id");
  });

  it("publishes a classified draft and refuses an unclassified development publish", () => {
    expect(draftPublish).toContain("owner_prepare_content_draft");
    expect(draftPublish).toContain("'draft'");
    expect(draftPublish).toContain("created := false");
    expect(draftPublish).toContain("Choose a city before publishing");
    expect(draftPublish).not.toContain("CREATE OR REPLACE FUNCTION public.owner_create_post");
    expect(authorTransferGuard).toContain("v_publishing");
    expect(authorTransferGuard).toContain("international publishing is not active");
    expect(sql).toContain(
      "AND NOT public.discovery_international_publishing_enabled() THEN"
    );
    expect(client).toContain("geographicDevPublishBlocked");
    expect(client).toContain("owner_prepare_content_draft");
    expect(client).toContain("publish_draft_with_its_place");
    expect(publishFlow).toContain("geographicDevPublishBlocked()");
    expect(publishFlow).toContain("geographicAssignmentDroppedOnOrdinaryPublish()");
    expect(publishFlow).toContain("GEOGRAPHIC_ASSIGNMENT_UNSAVED_MESSAGE");
    expect(client).toContain("This city can't be saved yet, so the post was not published.");
    expect(publishFlow.indexOf("geographicAssignmentDroppedOnOrdinaryPublish()")).toBeLessThan(
      publishFlow.indexOf("ownerCreatePost(")
    );
    expect(publishFlow).toContain("publishPreparedContent");
    const blockedAt = publishFlow.indexOf("geographicDevPublishBlocked()");
    const legacyCreate = publishFlow.indexOf('supabase.rpc("owner_create_post"');
    const ownerCall = publishFlow.indexOf("ownerCreatePost(");
    expect(blockedAt).toBeGreaterThan(-1);
    expect(ownerCall).toBeGreaterThan(blockedAt);
    expect(legacyCreate).toBe(-1);
    expect(profileSearch).toContain("username.ilike");
    expect(profileSearch).toContain("display_name.ilike");
    expect(profileSearch).not.toMatch(/discovery_|country_code|place_id/);
  });
});
