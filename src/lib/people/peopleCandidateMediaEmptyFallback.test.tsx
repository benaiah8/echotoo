/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import PeopleCandidateMedia from "../../components/people/PeopleCandidateMedia";

const PHOTO = "https://cdn.example.com/real-profile-photo.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const PRESET = "preset:owl_01";

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
});

describe("PeopleCandidateMedia empty fallback", () => {
  const media = readFileSync(
    join(process.cwd(), "src/components/people/PeopleCandidateMedia.tsx"),
    "utf8",
  );

  it("does not generate an initial or a new Echo assignment", () => {
    expect(media).not.toContain("profileIdentityInitial");
    expect(media).not.toContain("charAt(");
    expect(media).not.toContain("deterministicEchoPresetForIdentity");
    expect(media).toContain("resolvePeopleFeedEchoPreset");
    expect(media).toContain("EmptyFallback");
    expect(media).toContain('aria-label": canCyclePhotos');
    expect(media).not.toContain("supabase");
  });

  it("shows a photo, a stored Echo, or an empty circle", () => {
    const photo = renderToStaticMarkup(
      createElement(PeopleCandidateMedia, {
        source: {
          profile_photos: [PHOTO],
          echo_preset: PRESET,
          avatar_url: GOOGLE,
          display_name: "Mina",
          user_id: "user-1",
        },
        activeIndex: 0,
        presentation: "discover",
      }),
    );
    expect(photo).toContain(PHOTO);
    expect(photo).not.toContain('data-people-candidate-media-empty="true"');

    const echo = renderToStaticMarkup(
      createElement(PeopleCandidateMedia, {
        source: {
          profile_photos: [],
          echo_preset: PRESET,
          avatar_url: null,
          display_name: null,
          username: null,
          user_id: null,
        },
        activeIndex: 0,
        presentation: "discover",
      }),
    );
    expect(echo).toContain("owl_01");
    expect(echo).not.toContain('data-people-candidate-media-empty="true"');
    expect(echo).not.toContain("Hidden Organizer");

    const empty = renderToStaticMarkup(
      createElement(PeopleCandidateMedia, {
        source: {
          profile_photos: [],
          echo_preset: null,
          avatar_url: null,
          display_name: "Hidden Organizer",
          username: "secret-host",
          user_id: "organizer-1",
        },
        activeIndex: 0,
        presentation: "discover",
      }),
    );
    expect(empty).toContain('data-people-candidate-media-empty="true"');
    expect(empty).toContain("h-[38%]");
    expect(empty).toContain("rounded-full");
    expect(empty).toContain("bg-[var(--surface)]");
    expect(empty).not.toContain("Hidden Organizer");
    expect(empty).not.toContain("secret-host");
    expect(empty).not.toContain(">H<");
    expect(empty).not.toContain("owl_");
    expect(empty).not.toContain('aria-label="Show next photo"');

    const google = renderToStaticMarkup(
      createElement(PeopleCandidateMedia, {
        source: {
          profile_photos: [],
          echo_preset: null,
          avatar_url: GOOGLE,
          display_name: "Mina",
        },
        activeIndex: 0,
        presentation: "discover",
      }),
    );
    expect(google).not.toContain(">M<");
    expect(google).not.toContain('data-people-candidate-media-empty="true"');
  });
});
