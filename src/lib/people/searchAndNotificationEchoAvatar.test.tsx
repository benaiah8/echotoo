/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import NotificationItem from "../../components/notifications/NotificationItem";
import PeopleGridItem from "../../components/people/PeopleGridItem";
import SelectedPeopleSummary from "../../components/people/SelectedPeopleSummary";
import type { NotificationWithActor } from "../../types/notification";

const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PRESET = "preset:owl_01";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

function person(avatarUrl: string | null, echoPreset: string | null) {
  return {
    id: "user-1",
    displayName: "Mina",
    avatarUrl,
    echoPreset,
  };
}

function notification(
  avatarUrl: string | null,
  echoPreset: string | null,
): NotificationWithActor {
  return {
    id: "note-1",
    user_id: "viewer-1",
    actor_id: "user-1",
    type: "like",
    entity_type: "post",
    entity_id: "post-1",
    additional_data: {},
    is_read: false,
    created_at: "2026-11-01T00:00:00.000Z",
    actor: {
      id: "user-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: avatarUrl,
      echo_preset: echoPreset,
    },
  };
}

function notificationFace(
  avatarUrl: string | null,
  echoPreset: string | null,
): string {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(NotificationItem, {
        notification: notification(avatarUrl, echoPreset),
        onMarkAsRead: () => {},
      }),
    ),
  );
}

describe("search and notification Echo avatars", () => {
  it("keeps photo, then the stored owl, then the empty circle", () => {
    const photo = renderToStaticMarkup(
      createElement(PeopleGridItem, {
        person: person(PHOTO, PRESET),
      }),
    );
    expect(photo).toContain(PHOTO);
    expect(photo).not.toContain("owl_01");

    const gridEcho = renderToStaticMarkup(
      createElement(PeopleGridItem, {
        person: person(GOOGLE, PRESET),
      }),
    );
    const summaryEcho = renderToStaticMarkup(
      createElement(SelectedPeopleSummary, {
        people: [person(null, PRESET)],
        expanded: false,
        onToggle: () => {},
        onRemove: () => {},
      }),
    );
    expect(gridEcho).toContain("owl_01");
    expect(summaryEcho).toContain("owl_01");
    expect(gridEcho).not.toContain("googleusercontent.com");

    const empty = renderToStaticMarkup(
      createElement(SelectedPeopleSummary, {
        people: [person(null, null)],
        expanded: true,
        onToggle: () => {},
        onRemove: () => {},
      }),
    );
    expect(empty).toContain('data-avatar-empty="true"');
    expect(empty).not.toContain("owl_");
  });

  it("shows the same stored Echo on a notification actor", () => {
    const photo = notificationFace(PHOTO, PRESET);
    expect(photo).toContain(PHOTO);
    expect(photo).toContain("liked your post");
    expect(photo).not.toContain("owl_01");

    const echo = notificationFace(GOOGLE, PRESET);
    expect(echo).toContain("owl_01");
    expect(echo).not.toContain("googleusercontent.com");

    const missing = notificationFace(null, null);
    expect(missing).toContain('data-avatar-empty="true"');
    expect(missing).not.toContain("owl_");
  });

  it("adds the preset to the existing search select and actor batch only", () => {
    const search = read("api/queries/searchProfiles.ts");
    expect(search).toContain("avatar_url, echo_preset, member_no");
    expect(search.match(/\.from\("profiles"\)/g)).toHaveLength(1);
    expect(search).not.toContain("getProfilesByUserIds");
    expect(search).not.toContain("useEffect");

    const overlay = read("components/messages/NewMessageOverlay.tsx");
    expect(overlay).toContain("echoPreset: row.echo_preset ?? null");
    expect(overlay).toContain("echoPreset: p.echoPreset");

    const picker = read("components/messages/AddPeoplePicker.tsx");
    expect(picker).toContain("echoPreset: row.echo_preset ?? null");
    expect(picker).toContain("echoPreset: p.echo_preset ?? null");
    expect(picker).toContain("const toggleUser = useCallback");

    const notifications = read("api/services/notifications.ts");
    expect(notifications.match(/await getProfilesByUserIds\(/g)).toHaveLength(2);
    expect(notifications.match(/echo_preset: p\.echo_preset \?\? null/g)).toHaveLength(2);
    expect(notifications).not.toContain("useEffect");

    const item = read("components/notifications/NotificationItem.tsx");
    expect(item.match(/echoPreset=\{notification\.actor\?\.echo_preset\}/g)).toHaveLength(3);
    expect(item).toContain("to={linkTo}");
    expect(item).toContain("onClick={handleClick}");
    expect(read("components/people/PeopleGridItem.tsx")).not.toContain(
      "deterministicEchoPresetForIdentity",
    );
  });
});
