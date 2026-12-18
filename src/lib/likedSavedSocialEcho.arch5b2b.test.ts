/**
 * @vitest-environment jsdom
 * Arch-5B.2b — Liked / Saved / social-opportunity compact Echo identity.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Avatar from "../components/ui/Avatar";
import { parseProfileSocialOpportunity } from "../api/services/profileSocialOpportunities";
import { resolvePrimaryProfileFaceUrl } from "./avatarDisplayUrl";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import {
  convertLikedToFeedItem,
  convertSavedToFeedItem,
} from "./profilePostsConverters";
import type { LikedPostWithDetails } from "../api/services/likes";
import type { SavedPostWithDetails } from "../api/services/savedPosts";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const MIG = "20270120120000_liked_saved_social_echo_preset.sql";
const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FACE = `${USER}/avatar/face.webp`;
const ECHO = "preset:owl_04";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const LEGACY = "https://cdn.example.com/legacy.jpg";

function readMig(): string {
  return readFileSync(join(MIGRATIONS, MIG), "utf8").replace(/\r\n/g, "\n");
}

describe("Arch-5B.2b SQL contract", () => {
  const sql = readMig();

  it("1–6. patches three RPCs additively; preserves geo / auth / order contracts", () => {
    expect(sql).toContain("Local only. Do not apply without explicit approval");
    expect(sql).toContain(
      "public.get_user_posts_liked_with_related_data(uuid,uuid,integer,integer)",
    );
    expect(sql).toContain(
      "public.get_user_posts_saved_with_related_data(uuid,uuid,integer,integer)",
    );
    expect(sql).toContain("list_profile_social_opportunities");
    expect(sql).toContain("author_profile.echo_preset");
    expect(sql).toContain("source_author_echo_preset");
    expect(sql).toContain("author_profile.avatar_url");
    expect(sql).toContain("source_author_avatar_url");
    expect(sql).toContain("discovery_place_id");
    expect(sql).toContain("source_label");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("hits <> 1");
    expect(sql).not.toMatch(/\bJOIN\s+profiles\b/i);
    expect(sql).not.toContain("DROP FUNCTION");
    expect(sql).not.toContain("get_rsvp_list_with_profiles");
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION/);
  });

  it("17–18. no new per-result profile fetches; ordered after RSVP Echo", () => {
    expect(sql).not.toMatch(/\bFROM\s+profiles\b/i);
    const names = readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql"));
    expect(names).toContain(MIG);
    expect(names).toContain("20270119120000_rsvp_list_echo_preset.sql");
    expect(MIG > "20270119120000_rsvp_list_echo_preset.sql").toBe(true);
    expect(MIG > "20270118131000_posts_monotonic_updated_at.sql").toBe(true);
  });
});

describe("Arch-5B.2b Liked / Saved converters", () => {
  it("7. Liked author managed-photo identity", () => {
    const liked: LikedPostWithDetails = {
      id: "like-1",
      post_id: "post-1",
      created_at: "2024-06-01T00:00:00.000Z",
      posts: {
        id: "post-1",
        caption: "hi",
        type: "experience",
        visibility: "public",
        is_anonymous: false,
        created_at: "2024-06-01T00:00:00.000Z",
        author_id: USER,
        profiles: {
          username: "mina",
          display_name: "Mina",
          avatar_url: FACE,
          echo_preset: ECHO,
        },
        activities: [],
      },
    };
    const item = convertLikedToFeedItem(liked);
    expect(item.author_id).toBe(USER);
    expect(item.author?.avatar_url).toBe(FACE);
    expect(item.author?.echo_preset).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: item.author?.avatar_url,
        echo_preset: item.author?.echo_preset,
        profile_photos: null,
      }),
    ).toBe(FACE);
  });

  it("8. Saved author Echo-only identity", () => {
    const saved: SavedPostWithDetails = {
      id: "save-1",
      post_id: "post-2",
      created_at: "2024-06-01T00:00:00.000Z",
      posts: {
        id: "post-2",
        caption: "saved",
        type: "hangout",
        visibility: "public",
        is_anonymous: false,
        created_at: "2024-06-01T00:00:00.000Z",
        author_id: USER,
        profiles: {
          username: "mina",
          display_name: "Mina",
          avatar_url: null as unknown as string,
          echo_preset: ECHO,
        },
        activities: [],
      },
    };
    const item = convertSavedToFeedItem(saved);
    expect(item.author?.avatar_url).toBeNull();
    expect(item.author?.echo_preset).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: item.author?.avatar_url,
        echo_preset: item.author?.echo_preset,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });

  it("11–14. legacy / Google / omit / engagement keys", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: LEGACY,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBe(LEGACY);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: ECHO,
        profile_photos: null,
      }),
    ).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBeUndefined();

    const thin = convertLikedToFeedItem({
      id: "like-2",
      post_id: "post-3",
      created_at: "2024-06-02T00:00:00.000Z",
      posts: {
        id: "post-3",
        caption: "x",
        type: "experience",
        visibility: "public",
        is_anonymous: false,
        created_at: "2024-06-02T00:00:00.000Z",
        author_id: USER,
        profiles: {
          username: "mina",
          display_name: "Mina",
          avatar_url: FACE,
        },
        activities: [],
      },
    });
    expect(thin.author).not.toHaveProperty("echo_preset");
    expect(thin.author?.avatar_url).toBe(FACE);
  });
});

describe("Arch-5B.2b social opportunity identity", () => {
  it("9–12. Echo-only source author; correct userId; Avatar paints Echo", () => {
    const row = parseProfileSocialOpportunity({
      source_post_id: "post-s",
      source_type: "hangout",
      source_caption: "c",
      source_timezone: "Africa/Addis_Ababa",
      source_label: "Addis Ababa",
      source_country_code: "ET",
      source_cover_url: null,
      source_author_id: USER,
      source_author_profile_id: "prof-1",
      source_author_display_name: "Mina",
      source_author_username: "mina",
      source_author_avatar_url: null,
      source_author_echo_preset: ECHO,
      source_selected_dates: null,
      source_recurrence_days: null,
      source_is_recurring: false,
      created_at: "2024-06-01T00:00:00.000Z",
      duo: {
        opportunity_id: "opp-1",
        viewer_duo_joined: false,
        viewer_duo_interested: false,
      },
      group: null,
    });
    expect(row).not.toBeNull();
    expect(row!.source_author_id).toBe(USER);
    expect(row!.source_author_echo_preset).toBe(ECHO);
    expect(row!.source_label).toBe("Addis Ababa");
    expect(row!.source_country_code).toBe("ET");
    expect(row!.source_timezone).toBe("Africa/Addis_Ababa");

    const html = renderToStaticMarkup(
      createElement(Avatar, {
        url: row!.source_author_avatar_url,
        echoPreset: row!.source_author_echo_preset,
        userId: row!.source_author_id,
        name: "Mina",
        size: 24,
      }),
    );
    expect(html).toContain("owl");
    expect(html).not.toContain("googleusercontent");
  });

  it("10. Google-only social author falls back empty without inventing Echo", () => {
    const row = parseProfileSocialOpportunity({
      source_post_id: "post-g",
      source_type: "experience",
      source_caption: null,
      source_author_id: USER,
      source_author_profile_id: null,
      source_author_display_name: "Mina",
      source_author_username: "mina",
      source_author_avatar_url: GOOGLE,
      source_author_echo_preset: null,
      source_selected_dates: null,
      source_recurrence_days: null,
      source_is_recurring: null,
      source_cover_url: null,
      created_at: "2024-06-01T00:00:00.000Z",
      duo: {
        opportunity_id: "opp-2",
        viewer_duo_joined: false,
        viewer_duo_interested: false,
      },
      group: null,
    });
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: row!.source_author_avatar_url,
        echo_preset: row!.source_author_echo_preset,
        profile_photos: null,
      }),
    ).toBeUndefined();
  });

  it("15–16. Phase C + RSVP Echo migration untouched", () => {
    expect(hasManagedOwnUploadedProfilePhoto([FACE], USER)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([], USER)).toBe(false);
    const rsvp = readFileSync(
      join(MIGRATIONS, "20270119120000_rsvp_list_echo_preset.sql"),
      "utf8",
    );
    expect(rsvp).toContain("'echo_preset', p.echo_preset");
    expect(readMig()).not.toContain("get_rsvp_list_with_profiles");
  });
});
