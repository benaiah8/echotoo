import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCanonicalEditPostData } from "./editPostBootstrap";
import {
  contentGeographicFromRow,
  mergeContentGeographic,
  sourceLocationFromRow,
} from "./contentGeographic";
import { mergeUiCriticalPostFields } from "./mergeUiCriticalPostFields";
import { preserveViewerLocalFeedFields } from "./applyPostPatch";

const assigned = {
  id: "post-1",
  discovery_place_id: 344979,
  discovery_country_code: "ET",
  discovery_label: "Addis Ababa",
  discovery_timezone: "Africa/Addis_Ababa",
};

describe("content geographic contract", () => {
  it("keeps an assigned place and summarizes city and country", () => {
    expect(contentGeographicFromRow(assigned).discovery_label).toBe("Addis Ababa");
  });

  it("treats explicit nulls as no city", () => {
    const legacy = {
      discovery_place_id: null,
      discovery_country_code: null,
      discovery_label: null,
      discovery_timezone: null,
    };
    expect(contentGeographicFromRow(legacy).discovery_label).toBeNull();
  });

  it("does not invent a city when the response omitted the fields", () => {
    expect(contentGeographicFromRow({ id: "old" })).toEqual({});
  });

  it("does not let a missing response erase a known assignment", () => {
    const merged = mergeContentGeographic(assigned, { id: "post-1", caption: "edited" } as never) as typeof assigned & { caption: string };
    expect(merged.discovery_label).toBe("Addis Ababa");
    expect(merged.discovery_timezone).toBe("Africa/Addis_Ababa");
    expect(merged.caption).toBe("edited");
  });

  it("replaces the whole assignment and does not mix a partial city", () => {
    const moved = mergeContentGeographic(assigned, {
      id: "post-1",
      discovery_place_id: 335035,
      discovery_country_code: "ET",
      discovery_label: "Hawassa",
      discovery_timezone: "Africa/Addis_Ababa",
    });
    expect(moved.discovery_label).toBe("Hawassa");
    expect(moved.discovery_place_id).toBe(335035);
    const partial = mergeContentGeographic(assigned, {
      discovery_place_id: 335035,
    } as never) as typeof assigned;
    expect(partial.discovery_place_id).toBe(344979);
    expect(partial.discovery_label).toBe("Addis Ababa");
    expect(partial.discovery_timezone).toBe("Africa/Addis_Ababa");
    const cleared = mergeContentGeographic(assigned, {
      discovery_place_id: null,
      discovery_country_code: null,
      discovery_label: null,
      discovery_timezone: null,
    } as never) as typeof assigned;
    expect(cleared.discovery_label).toBeNull();
  });

  it("keeps the known city when a soft refresh omits geographic keys", () => {
    const fresh = { id: "post-1", caption: "server", like_count: 2 };
    const kept = preserveViewerLocalFeedFields(
      fresh as Record<string, unknown>,
      assigned as Record<string, unknown>
    );
    expect(kept.discovery_label).toBe("Addis Ababa");
    expect(kept.caption).toBe("server");
    expect(kept.like_count).toBe(2);
  });

  it("keeps the known city when detail hydration omits geographic keys", () => {
    const merged = mergeUiCriticalPostFields(assigned, { id: "post-1", like_count: null });
    expect(merged.discovery_timezone).toBe("Africa/Addis_Ababa");
    expect(merged.like_count).toBeUndefined();
  });

  it("leaves a coordinate off the public fields and the edit place", () => {
    const row = {
      ...assigned,
      discovery_point: "0101000020E6100000",
      discovery_pool: "verified",
    };
    expect(contentGeographicFromRow(row)).not.toHaveProperty("discovery_point");
    const edit = buildCanonicalEditPostData(
      {
        type: "hangout",
        caption: "Evening",
        ...assigned,
        discovery_point: "0101000020E6100000",
      } as never,
      []
    );
    expect(edit.contentPlace).toMatchObject({
      geonameId: 344979,
      name: "Addis Ababa",
      countryCode: "ET",
      timeZone: "Africa/Addis_Ababa",
    });
    expect(JSON.stringify(edit)).not.toContain("0101000020");
    expect(edit.contentPlace).toBeTruthy();
    expect(buildCanonicalEditPostData(
      {
        id: "legacy",
        type: "hangout",
        caption: "Old",
        discovery_place_id: null,
        discovery_label: null,
        discovery_country_code: null,
        discovery_timezone: null,
      },
      []
    ).contentPlace).toBeNull();
  });

  it("copies a People source city only when label and country arrive together", () => {
    expect(sourceLocationFromRow({ source_timezone: "Africa/Addis_Ababa" })).toEqual({});
    expect(sourceLocationFromRow({ source_label: "Hawassa" })).toEqual({});
    expect(
      sourceLocationFromRow({
        source_label: "Hawassa",
        source_country_code: "ET",
      })
    ).toEqual({ source_label: "Hawassa", source_country_code: "ET" });
    expect(sourceLocationFromRow({ source_label: null, source_country_code: null })).toEqual({
      source_label: null,
      source_country_code: null,
    });
  });
});

describe("content geographic projection migration", () => {
  const sql = readFileSync(
    "supabase/migrations/20270118120000_content_geographic_projection.sql",
    "utf8"
  );

  it("adds the four stored fields and the People source fields without a reference join", () => {
    expect(sql).toContain("get_feed_with_related_data");
    expect(sql).toContain("get_post_detail_with_related_data");
    expect(sql).toContain("get_user_posts_created_with_related_data");
    expect(sql).toContain("get_user_posts_saved_with_related_data");
    expect(sql).toContain("get_user_posts_liked_with_related_data");
    expect(sql).toContain("list_combined_discover_candidates");
    expect(sql).toContain("list_discover_pair_up_candidates");
    expect(sql).toContain("list_open_plan_candidates");
    expect(sql).toContain("list_group_up_candidates");
    expect(sql).toContain("list_profile_social_opportunities");
    expect(sql).toContain("discovery_place_id");
    expect(sql).toContain("discovery_country_code");
    expect(sql).toContain("discovery_label");
    expect(sql).toContain("discovery_timezone");
    expect(sql).toContain("source_label");
    expect(sql).toContain("source_country_code");
    expect(sql).toContain("''updated_at'', fp.updated_at");
    expect(sql).toContain("''updated_at'', p.updated_at");
    expect(sql).toContain("''updated_at'', updated_at");
    expect(sql).not.toContain("JOIN public.geo_places");
    expect(sql).not.toContain("p.discovery_point");
    expect(sql).not.toContain("fp.discovery_point");
    expect(sql).not.toContain("p.discovery_pool");
    expect(sql).not.toMatch(/\bORDER BY\b/);
    expect(sql).not.toMatch(/\bOFFSET\b/);
    expect(sql).not.toMatch(/\bLIMIT\b/);
  });
});

describe("content geographic mappers", () => {
  const files = [
    "src/api/queries/getPublicFeed.ts",
    "src/api/queries/getPostById.ts",
    "src/api/queries/getUserPostsCreated.ts",
    "src/api/services/savedPosts.ts",
    "src/api/services/likes.ts",
    "src/lib/profilePostsConverters.ts",
    "src/api/services/openPlans.ts",
    "src/api/services/groupUp.ts",
    "src/api/services/pairUp.ts",
    "src/api/services/profileSocialOpportunities.ts",
  ];

  it("carries the shared fields through every affected mapper", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source.includes("contentGeographicFromRow") || source.includes("sourceLocationFromRow")).toBe(
        true
      );
    }
  });
});
