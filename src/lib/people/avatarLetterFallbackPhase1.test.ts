/**
 * Phase 1 local letter fallbacks: photo, stored Echo, then a neutral circle.
 * Google letter images are not photos. No new Echo is assigned from a name or id.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PeopleComposerContextCard from "../../components/people/PeopleComposerContextCard";
import ProfileIdentityMedia from "../../components/profile/ProfileIdentityMedia";
import { getAvatarPresetUrl } from "../avatarPresets";
import MatchDeckCard from "../../pages/people/MatchDeckCard";
import type { PairUpCandidate } from "./types";

const root = join(__dirname, "../..");
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const PRESET = "preset:owl_01";

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

function candidate(
  partial: Partial<PairUpCandidate> = {},
): PairUpCandidate {
  return {
    opportunity_id: "opp-1",
    source_post_id: "post-1",
    creator_id: "creator-1",
    description: "Bring a board game",
    discoverable_until: "",
    created_at: "",
    display_name: "Mina",
    username: "secret-host",
    avatar_url: null,
    profile_photos: [],
    echo_preset: null,
    expressed_by_me: false,
    profile_id: "profile-1",
    bio: "Likes late walks",
    source_caption: null,
    source_type: "hangout",
    source_created_at: null,
    source_selected_dates: null,
    source_is_recurring: null,
    source_recurrence_days: null,
    ...partial,
  };
}

describe("avatar letter fallback phase 1", () => {
  const identity = read("components/profile/ProfileIdentityMedia.tsx");
  const composer = read("components/people/PeopleComposerContextCard.tsx");
  const deck = read("pages/people/MatchDeckCard.tsx");

  it("does not assign a new Echo or keep the local letter helpers", () => {
    for (const source of [identity, deck]) {
      expect(source).not.toContain("deterministicEchoPresetForIdentity");
      expect(source).not.toContain("resolveDisplayEchoPreset");
      expect(source).not.toContain("resolvePeopleFeedEchoPreset");
      expect(source).not.toContain("profileIdentityInitial");
      expect(source).not.toContain("charAt(");
    }
    expect(composer).toContain("resolvePeopleFeedEchoPreset");
    expect(composer).not.toContain("profileIdentityInitial");
    expect(composer).not.toContain("charAt(");
    expect(composer).not.toContain("deterministicEchoPresetForIdentity");
  });

  it("shows a real photo before Echo or an empty circle", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileIdentityMedia, {
        source: {
          profile_photos: [PHOTO],
          echo_preset: PRESET,
          avatar_url: GOOGLE,
          display_name: "Mina",
          user_id: "user-1",
        },
        mode: "primary",
      }),
    );
    expect(html).toContain(PHOTO);
    expect(html).not.toContain("googleusercontent.com");
    expect(html).not.toContain('data-profile-identity-empty="true"');
  });

  it("shows a stored Echo and ignores a Google letter image", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileIdentityMedia, {
        source: {
          profile_photos: [GOOGLE],
          echo_preset: PRESET,
          avatar_url: GOOGLE,
          display_name: "Hidden Organizer",
          username: "secret-host",
          user_id: "organizer-1",
        },
        mode: "primary",
      }),
    );
    expect(html).toContain("owl_01");
    expect(html).not.toContain("googleusercontent.com");
    expect(html).not.toContain("Hidden Organizer");
    expect(html).not.toContain("secret-host");
    expect(html).not.toContain("organizer-1");
    expect(html).not.toContain('data-profile-identity-empty="true"');
  });

  it("uses a neutral circle when photo and Echo are both missing", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileIdentityMedia, {
        source: {
          profile_photos: [GOOGLE],
          echo_preset: null,
          avatar_url: GOOGLE,
          display_name: "Hidden Organizer",
          username: "secret-host",
          user_id: "organizer-1",
          profile_id: "profile-secret",
        },
        mode: "carousel",
      }),
    );
    expect(html).toContain('data-profile-identity-empty="true"');
    expect(html).not.toContain("googleusercontent.com");
    expect(html).not.toContain("owl_");
    expect(html).not.toContain("Hidden Organizer");
    expect(html).not.toContain("secret-host");
    expect(html).not.toContain(">H<");
    expect(html).not.toContain('aria-label="Show next photo"');
  });

  it("keeps the carousel photo label when more than one real photo exists", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileIdentityMedia, {
        source: {
          profile_photos: [PHOTO, "https://cdn.example.com/second-photo.jpg"],
          echo_preset: null,
          avatar_url: null,
        },
        mode: "carousel",
      }),
    );
    expect(html).toContain('aria-label="Show next photo"');
    expect(html).toContain(PHOTO);
  });

  it("keeps composer photo, stored Echo, and anonymous title", () => {
    const photo = renderToStaticMarkup(
      createElement(PeopleComposerContextCard, {
        identitySource: {
          profile_photos: [PHOTO],
          echo_preset: PRESET,
          avatar_url: GOOGLE,
          display_name: null,
          username: "secret-host",
        },
        displayName: "Open Plan",
        caption: "Board games",
        onClose: () => {},
      }),
    );
    expect(photo).toContain(PHOTO);
    expect(photo).not.toContain("googleusercontent.com");
    expect(photo).toContain("Open Plan");
    expect(photo).toContain('aria-label="Close"');
    expect(photo).not.toContain("secret-host");

    const echo = renderToStaticMarkup(
      createElement(PeopleComposerContextCard, {
        identitySource: {
          profile_photos: [GOOGLE],
          echo_preset: PRESET,
          avatar_url: null,
          display_name: null,
          username: null,
        },
        displayName: "Open Plan",
        feedNeutralEchoSeed: "opp-9",
        onClose: () => {},
      }),
    );
    expect(echo).toContain("owl_01");
    expect(echo).not.toContain("googleusercontent.com");
    expect(echo).not.toContain('data-people-composer-context-avatar-empty="true"');
    expect(echo).toContain("Open Plan");
  });

  it("shows a Match Deck photo, preset, or neutral circle", () => {
    const presetUrl = getAvatarPresetUrl(PRESET);
    expect(presetUrl).toBeTruthy();

    const photo = renderToStaticMarkup(
      createElement(MatchDeckCard, {
        candidate: candidate({ avatar_url: PHOTO }),
        photos: [PHOTO],
        photoIndex: 0,
        isCurrent: true,
        withPhoto: true,
        photoKind: "photo",
        onOpenProfile: () => {},
      }),
    );
    expect(photo).toContain(PHOTO);
    expect(photo).toContain('aria-label="Open profile"');
    expect(photo).not.toContain('data-match-deck-avatar-empty="true"');

    const preset = renderToStaticMarkup(
      createElement(MatchDeckCard, {
        candidate: candidate({ avatar_url: PRESET, display_name: "Mina" }),
        photos: [presetUrl!],
        photoIndex: 0,
        isCurrent: true,
        withPhoto: true,
        photoKind: "preset",
      }),
    );
    expect(preset).toContain("owl_01");
    expect(preset).not.toContain('data-match-deck-avatar-empty="true"');

    const empty = renderToStaticMarkup(
      createElement(MatchDeckCard, {
        candidate: candidate({
          avatar_url: GOOGLE,
          display_name: null,
          username: "secret-host",
        }),
        photos: [GOOGLE],
        photoIndex: 0,
        isCurrent: true,
        withPhoto: true,
        photoKind: "photo",
        hideUsername: true,
        onOpenProfile: () => {},
      }),
    );
    expect(empty).toContain('data-match-deck-avatar-empty="true"');
    expect(empty).not.toContain("googleusercontent.com");
    expect(empty).not.toContain("owl_");
    expect(empty).not.toContain("secret-host");
    expect(empty).toContain("Someone");
    expect(empty).toContain('aria-label="Open profile"');
    expect(empty).not.toContain(">S<");
  });
});
