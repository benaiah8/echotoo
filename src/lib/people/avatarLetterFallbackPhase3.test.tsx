/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import Comment from "../../components/ui/Comment";
import Avatar from "../../components/ui/Avatar";
import NotificationItem from "../../components/notifications/NotificationItem";
import type { CommentWithDetails } from "../../types/comment";
import type { NotificationWithActor } from "../../types/notification";

const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const BROKEN = "https://cdn.example.com/broken-profile-photo.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PRESET = "preset:owl_01";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

function comment(avatarUrl: string | null): CommentWithDetails {
  return {
    id: "comment-1",
    post_id: "post-1",
    author_id: "author-1",
    content: "See you there",
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    is_deleted: false,
    author: {
      id: "author-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: avatarUrl ?? undefined,
    },
    like_count: 0,
    is_liked: false,
  };
}

function notification(avatarUrl: string | null): NotificationWithActor {
  return {
    id: "note-1",
    user_id: "viewer-1",
    actor_id: "author-1",
    type: "like",
    entity_type: "post",
    entity_id: "post-1",
    additional_data: {},
    is_read: true,
    created_at: "2026-11-01T00:00:00.000Z",
    actor: {
      id: "author-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: avatarUrl,
    },
  };
}

describe("shared Avatar default fallback", () => {
  const avatarSrc = read("components/ui/Avatar.tsx");
  let reactRoot: Root | null = null;

  afterEach(() => {
    reactRoot?.unmount();
    reactRoot = null;
    document.body.innerHTML = "";
  });

  it("does not assign an Echo or add a profile request", () => {
    expect(avatarSrc).not.toContain("deterministicEchoPresetForIdentity");
    expect(avatarSrc).not.toContain("resolveDisplayEchoPreset");
    expect(avatarSrc).not.toContain("supabase");
    expect(avatarSrc).toContain('aria-label="avatar"');
    expect(avatarSrc).toContain("onError");
    expect(read("components/ui/Comment.tsx")).toContain("<Avatar");
    expect(read("components/notifications/NotificationItem.tsx")).toContain(
      'variant="default"',
    );
    expect(read("pages/messages/DirectMessagePage.tsx")).toContain(
      "disableInnerPointer",
    );
  });

  it("shows a photo, a stored preset, or an empty circle", () => {
    const photo = renderToStaticMarkup(
      createElement(Avatar, { url: PHOTO, name: "Mina", size: 32 }),
    );
    expect(photo).toContain(PHOTO);
    expect(photo).toContain('aria-label="avatar"');
    expect(photo).toContain("width:32px");
    expect(photo).toContain("height:32px");
    expect(photo).not.toContain('data-avatar-empty="true"');
    expect(photo).not.toContain(">M<");

    const preset = renderToStaticMarkup(
      createElement(Avatar, { url: PRESET, name: "Mina", size: 40 }),
    );
    expect(preset).toContain("owl_01");
    expect(preset).toContain("width:40px");
    expect(preset).not.toContain('data-avatar-empty="true"');

    const google = renderToStaticMarkup(
      createElement(Avatar, { url: GOOGLE, name: "Mina", userId: "user-1", size: 28 }),
    );
    expect(google).toContain('data-avatar-empty="true"');
    expect(google).not.toContain("googleusercontent.com");
    expect(google).not.toContain("owl_");
    expect(google).not.toContain(">M<");

    const missing = renderToStaticMarkup(
      createElement(Avatar, { url: null, name: "Mina", size: 32 }),
    );
    expect(missing).toContain('data-avatar-empty="true"');
    expect(missing).not.toContain(">M<");
  });

  it("keeps anonymous letters, emoji, and the hat mark", () => {
    const letter = renderToStaticMarkup(
      createElement(Avatar, {
        variant: "anon",
        anonymousAvatar: "K",
        name: "Hidden",
        size: 40,
      }),
    );
    expect(letter).toContain(">K<");
    expect(letter).not.toContain('data-avatar-empty="true"');

    const emoji = renderToStaticMarkup(
      createElement(Avatar, {
        variant: "anon",
        anonymousAvatar: "🌙",
        name: "Hidden",
        size: 40,
      }),
    );
    expect(emoji).toContain("🌙");

    const hat = renderToStaticMarkup(
      createElement(Avatar, { variant: "anon", name: "Hidden", size: 40 }),
    );
    expect(hat).toContain("<svg");
    expect(hat).not.toContain('data-avatar-empty="true"');
    expect(hat).not.toContain(">H<");
  });

  it("falls back from a broken photo without a letter", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    reactRoot = createRoot(host);
    await act(async () => {
      reactRoot!.render(
        createElement(Avatar, { url: BROKEN, name: "Mina", size: 32 }),
      );
    });
    expect(host.querySelector("img")?.getAttribute("src")).toBe(BROKEN);
    await act(async () => {
      host.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(host.innerHTML).toContain('data-avatar-empty="true"');
    expect(host.innerHTML).not.toContain(">M<");
    expect(host.querySelector("[aria-label='avatar']")).toBeTruthy();
  });

  it("still renders comment, notification, and DM avatar props without a request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 204 }),
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    reactRoot = createRoot(host);
    await act(async () => {
      reactRoot!.render(
        createElement(
          MemoryRouter,
          null,
          createElement(
            "div",
            null,
            createElement(Comment, { comment: comment(null) }),
            createElement(NotificationItem, {
              notification: notification(GOOGLE),
              onMarkAsRead: () => {},
            }),
            createElement(Avatar, {
              url: PHOTO,
              name: "Mina",
              userId: "sender-1",
              size: 30,
              tightLineBox: true,
              disableInnerPointer: true,
            }),
          ),
        ),
      );
    });
    expect(host.innerHTML).toContain("See you there");
    expect(host.innerHTML).toContain("liked your post");
    expect(host.innerHTML).toContain(PHOTO);
    expect(host.innerHTML).toContain('data-avatar-empty="true"');
    expect(host.innerHTML).not.toContain("googleusercontent.com");
    expect(host.innerHTML).not.toContain(">M<");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
