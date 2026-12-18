/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Avatar from "../components/ui/Avatar";
import { patchPostAuthorForProfileUpdate } from "./profileAuthorSync";

const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PRESET = "preset:owl_01";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function face(url: string | null, echoPreset?: string | null): string {
  return renderToStaticMarkup(
    createElement(Avatar, { url, echoPreset, name: "Mina", size: 40 }),
  );
}

describe("feed and detail author Echo", () => {
  it("patches the three installed RPCs from the joined author profile", () => {
    const sql = read(
      "supabase/migrations/20270103120000_feed_author_echo_preset.sql",
    );
    expect(sql).toContain(
      "public.get_feed_with_related_data(post_type,text[],text,integer,integer,uuid,date,text,boolean,date,date,text[],text[],boolean)",
    );
    expect(sql).toContain(
      "public.get_post_detail_with_related_data(uuid,uuid)",
    );
    expect(sql).toContain(
      "public.get_user_posts_created_with_related_data(uuid,uuid,integer,integer,boolean,boolean)",
    );
    expect(sql).toContain("author_profile.echo_preset");
    expect(sql).toContain("hits <> 1");
    expect(sql).not.toMatch(/\bJOIN\b/i);
    expect(sql).not.toMatch(/\bORDER BY\b/i);
    expect(sql).not.toMatch(/\bLIMIT\b/i);
    expect(sql).not.toMatch(/\bDROP FUNCTION\b/i);
    expect(sql).not.toMatch(/\bGRANT\b/);
  });

  it("keeps echo_preset on the existing feed, detail, and profile parses", () => {
    const feed = read("src/api/queries/getPublicFeed.ts");
    const detail = read("src/api/queries/getPostById.ts");
    const profilePosts = read("src/api/queries/getUserPostsCreated.ts");
    const body = read("src/components/detail/PostDetailBody.tsx");
    const post = read("src/components/Post.tsx");

    // Concurrent feed path: author is RPC passthrough (`author: post.author`).
    // echo_preset remains on the author type; the old profiles! join selects were removed.
    expect(feed.match(/echo_preset/g)?.length).toBeGreaterThanOrEqual(2);
    expect(feed).toContain("author: post.author");
    expect(feed).toContain("author_id: post.author_id");
    expect(feed).not.toContain("getProfilesByUserIds");
    expect(detail).toContain("author: post.author");
    expect(detail).toContain("author_id: post.author_id");
    expect(detail).toContain("echo_preset");
    expect(detail).not.toContain("getProfilesByUserIds");
    expect(profilePosts).toContain("author: post.author");
    expect(profilePosts).toContain("author_id: post.author_id");
    expect(body).toContain(
      "echoPreset={anon ? undefined : post.author?.echo_preset}",
    );
    expect(post).toContain(
      "echoPreset={isAnonymous ? undefined : author?.echo_preset}",
    );
    expect(post).toContain("authorId={isAnonymous ? undefined : authorId}");
    expect(read("src/components/ui/Comment.tsx")).toContain(
      "echoPreset={comment.author?.echo_preset}",
    );
    expect(read("src/sections/profile/OwnProfilePostsSection.tsx")).toContain(
      "echo_preset: profile.echo_preset ?? null",
    );
    expect(read("src/sections/profile/OtherProfilePostsSection.tsx")).toContain(
      "echo_preset: profile.echo_preset ?? null",
    );
  });

  it("prefers a photo, then the stored Echo, then the empty circle", () => {
    const photo = face(PHOTO, PRESET);
    expect(photo).toContain(PHOTO);
    expect(photo).not.toContain("owl_01");

    const echo = face(GOOGLE, PRESET);
    expect(echo).toContain("owl_01");
    expect(echo).not.toContain("googleusercontent.com");
    expect(echo).not.toContain('data-avatar-empty="true"');

    const missing = face(null, null);
    expect(missing).toContain('data-avatar-empty="true"');
    expect(missing).not.toContain("owl_");
  });

  it("keeps a cached author Echo when display fields are patched", () => {
    const patched = patchPostAuthorForProfileUpdate(
      {
        author_id: "user-1",
        is_anonymous: false,
        author: {
          id: "profile-1",
          username: "old",
          display_name: "Old",
          avatar_url: GOOGLE,
          echo_preset: PRESET,
        },
      },
      {
        id: "profile-1",
        user_id: "user-1",
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
      },
    );
    expect(patched?.author).toMatchObject({
      username: "mina",
      display_name: "Mina",
      avatar_url: null,
      echo_preset: PRESET,
    });
  });
});
