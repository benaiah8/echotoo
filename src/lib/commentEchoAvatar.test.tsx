/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import Comment from "../components/ui/Comment";
import type { CommentWithDetails } from "../types/comment";

const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PRESET = "preset:owl_01";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

function row(
  id: string,
  content: string,
  avatarUrl: string | null,
  echoPreset: string | null,
  parentId: string | null = null,
): CommentWithDetails {
  return {
    id,
    post_id: "post-1",
    author_id: "author-1",
    parent_id: parentId,
    content,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    is_deleted: false,
    author: {
      id: "author-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: avatarUrl ?? undefined,
      echo_preset: echoPreset,
    },
    like_count: 0,
    is_liked: false,
  };
}

function renderComment(comment: CommentWithDetails): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(Comment, { comment })),
  );
}

describe("comment and reply Echo fallback", () => {
  it("keeps the selected Echo on the existing author batch", () => {
    const source = read("api/services/comments.ts");
    expect(source.match(/await getProfilesByUserIds\(/g)).toHaveLength(1);
    expect(source).toContain("echo_preset: p.echo_preset");
    expect(source).toContain("echo_preset: author.echo_preset ?? null");
    expect(source).not.toContain('from("profiles")');
    expect(read("components/ui/Comment.tsx")).toContain(
      "echoPreset={comment.author?.echo_preset}",
    );
    expect(read("components/ui/Comment.tsx")).toContain("<Comment");
  });

  it("shows a photo before Echo, then Echo, then the empty circle", () => {
    const photo = renderComment(row("c1", "photo comment", PHOTO, PRESET));
    expect(photo).toContain(PHOTO);
    expect(photo).not.toContain("owl_01");

    const echo = renderComment(row("c2", "echo comment", GOOGLE, PRESET));
    expect(echo).toContain("owl_01");
    expect(echo).not.toContain("googleusercontent.com");
    expect(echo).not.toContain('data-avatar-empty="true"');

    const missing = renderComment(row("c3", "empty comment", null, null));
    expect(missing).toContain('data-avatar-empty="true"');
    expect(missing).not.toContain("owl_");
    expect(missing).not.toContain(">M<");
  });

  it("uses the same fallback for a reply", () => {
    const html = renderComment({
      ...row("c-parent", "parent", PHOTO, null),
      replies: [row("c-reply", "reply note", null, PRESET, "c-parent")],
    });
    expect(html).toContain(PHOTO);
    expect(html).toContain("reply note");
    expect(html).toContain("owl_01");
    expect(html).toContain('data-comment-id="c-reply"');
  });
});
