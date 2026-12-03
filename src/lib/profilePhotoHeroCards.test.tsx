/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ProfilePhotoHero from "../components/profile/ProfilePhotoHero";
import Avatar from "../components/ui/Avatar";
import {
  buildProfileHeroCards,
  visibleProfileHeroPhotos,
} from "./profilePhotoHeroPresentation";

const PHOTO_A = "https://cdn.example.com/photo-a.jpg";
const PHOTO_B = "https://cdn.example.com/photo-b.jpg";
const PHOTO_C = "https://cdn.example.com/photo-c.jpg";
const GOOGLE = "https://lh3.googleusercontent.com/a/acg8example=s96-c";
const CLOUDINARY = "https://res.cloudinary.com/demo/image/upload/sample.jpg";
const PRESET = "preset:owl_01";
const BROKEN = "https://cdn.example.com/broken-profile-photo.jpg";

function cards(photos: string[], showAdd: boolean) {
  return buildProfileHeroCards(
    visibleProfileHeroPhotos({ profile_photos: photos }),
    showAdd,
  );
}

function hero(props: {
  photos?: string[];
  avatarUrl?: string | null;
  echoPreset?: string | null;
  userId?: string | null;
  showEmptySlots?: boolean;
  onAddPhoto?: () => void;
  memberNo?: number | null;
}) {
  return renderToStaticMarkup(
    createElement(ProfilePhotoHero, {
      profilePhotos: props.photos ?? [],
      avatarUrl: props.avatarUrl ?? null,
      echoPreset: props.echoPreset ?? null,
      userId: props.userId,
      displayName: "Mina",
      memberNo: props.memberNo,
      showEmptySlots: props.showEmptySlots,
      onAddPhoto: props.onAddPhoto,
    }),
  );
}

describe("profile photo cards", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  function installMatchMedia() {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
  it("shows exactly one Add card for zero, one, and two valid photos", () => {
    for (const photos of [[], [PHOTO_A], [PHOTO_A, PHOTO_B]]) {
      const items = cards(photos, true);
      expect(items.filter((item) => item.kind === "add")).toHaveLength(1);
      expect(items.filter((item) => item.kind === "photo")).toHaveLength(
        photos.length,
      );
    }
    expect(cards([PHOTO_A, PHOTO_B, PHOTO_C], true).some((item) => item.kind === "add")).toBe(
      false,
    );
  });

  it("drops invalid entries and keeps the Add card in front of the stack", () => {
    const items = cards([GOOGLE, CLOUDINARY, "preset:owl_99", PHOTO_A], true);
    expect(items.map((item) => item.kind)).toEqual(["photo", "add"]);
    expect(items[0]).toMatchObject({ kind: "photo", path: PHOTO_A });

    installMatchMedia();
    const html = hero({
      photos: [GOOGLE, CLOUDINARY],
      showEmptySlots: true,
    });
    expect(html.match(/data-profile-hero-item="add"/g)).toHaveLength(1);
    expect(html).not.toContain("googleusercontent.com");
    expect(html).not.toContain("cloudinary.com");
    expect(html).toContain('aria-label="Add profile photo"');
  });

  it("calls the existing add handler and restores Add after the last photo is removed", async () => {
    installMatchMedia();
    const onAddPhoto = vi.fn();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(ProfilePhotoHero, {
          profilePhotos: [],
          showEmptySlots: true,
          onAddPhoto,
          displayName: "Mina",
        }),
      );
    });
    host.querySelector<HTMLButtonElement>('button[aria-label="Add profile photo"]')?.click();
    expect(onAddPhoto).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.render(
        createElement(ProfilePhotoHero, {
          profilePhotos: [PHOTO_A],
          showEmptySlots: true,
          onAddPhoto,
          displayName: "Mina",
          profileId: "profile-a",
        }),
      );
    });
    expect(host.querySelectorAll('[data-profile-hero-item="photo"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-profile-hero-item="add"]')).toHaveLength(1);
    expect(host.innerHTML).toContain(PHOTO_A);

    await act(async () => {
      root.render(
        createElement(ProfilePhotoHero, {
          profilePhotos: [],
          showEmptySlots: true,
          onAddPhoto,
          displayName: "Mina",
          profileId: "profile-b",
        }),
      );
    });
    expect(host.querySelector('button[aria-label="Add profile photo"]')).toBeTruthy();
    expect(host.querySelectorAll('[data-profile-hero-item="add"]')).toHaveLength(1);
    root.unmount();
  });

  it("clears the member badge on an Echo-only profile without moving photo cards", () => {
    installMatchMedia();
    const echoOnly = hero({
      photos: [],
      avatarUrl: GOOGLE,
      echoPreset: PRESET,
      userId: "user-1",
      memberNo: 123456,
    });
    expect(echoOnly).toContain("mt-3");
    expect(echoOnly).toContain("pt-5");
    expect(echoOnly).not.toContain("pt-7");
    expect(echoOnly).not.toContain("pt-4");
    expect(echoOnly).toContain("-translate-x-1/2");
    expect(echoOnly).toContain("-translate-y-[46%]");
    expect(echoOnly).toContain("tabular-nums");
    expect(echoOnly).toContain("clamp(7.5rem, min(42vw, 22dvh), 9rem)");
    expect(echoOnly).toContain(Number(123456).toLocaleString());

    const withPhotos = hero({
      photos: [PHOTO_A, PHOTO_B],
      showEmptySlots: true,
      memberNo: 66,
    });
    expect(withPhotos).toContain("pt-4");
    expect(withPhotos).not.toContain("pt-5");
    expect(withPhotos).not.toContain("pt-7");
    expect(withPhotos).not.toContain("mt-3");
    expect(withPhotos).toContain(PHOTO_A);
    expect(withPhotos).toContain("#66");
  });

  it("does not give other profiles an Add action", () => {
    installMatchMedia();
    const html = hero({
      photos: [],
      avatarUrl: GOOGLE,
      echoPreset: PRESET,
      userId: "user-1",
    });
    expect(html).not.toContain("Add profile photo");
    expect(html).not.toContain('data-profile-hero-item="add"');
    expect(html).toContain("owl_01");
    expect(html).not.toContain("googleusercontent.com");
  });
});

describe("echo avatar fallback", () => {
  let root: Root | null = null;

  afterEach(() => {
    root?.unmount();
    root = null;
    document.body.innerHTML = "";
  });

  it("prefers a photo, then a stored Echo, then the empty circle", async () => {
    const photo = renderToStaticMarkup(
      createElement(Avatar, {
        url: PHOTO_A,
        echoPreset: PRESET,
        name: "Mina",
        size: 32,
      }),
    );
    expect(photo).toContain(PHOTO_A);
    expect(photo).not.toContain("owl_01");

    const google = renderToStaticMarkup(
      createElement(Avatar, {
        url: GOOGLE,
        echoPreset: PRESET,
        name: "Mina",
        userId: "user-echo",
        size: 32,
      }),
    );
    expect(google).toContain("owl_01");
    expect(google).not.toContain("googleusercontent.com");
    expect(google).not.toContain('data-avatar-empty="true"');

    const missing = renderToStaticMarkup(
      createElement(Avatar, {
        url: null,
        echoPreset: null,
        name: "Mina",
        userId: "user-empty",
        size: 32,
      }),
    );
    expect(missing).toContain('data-avatar-empty="true"');
    expect(missing).not.toContain("owl_");
    expect(missing).not.toContain(">M<");

    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        createElement(Avatar, {
          url: BROKEN,
          echoPreset: PRESET,
          name: "Mina",
          size: 32,
        }),
      );
    });
    expect(host.querySelector("img")?.getAttribute("src")).toBe(BROKEN);
    await act(async () => {
      host.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(host.innerHTML).toContain("owl_01");
    expect(host.innerHTML).not.toContain('data-avatar-empty="true"');
    expect(host.innerHTML).not.toContain(">M<");
  });

  it("carries the loaded profile Echo into profile posts without a new query", () => {
    const other = readFileSync(
      join(process.cwd(), "src/sections/profile/OtherProfilePostsSection.tsx"),
      "utf8",
    );
    const own = readFileSync(
      join(process.cwd(), "src/sections/profile/OwnProfilePostsSection.tsx"),
      "utf8",
    );
    const post = readFileSync(
      join(process.cwd(), "src/components/Post.tsx"),
      "utf8",
    );
    for (const source of [other, own]) {
      expect(source).toContain("echo_preset: profile.echo_preset ?? null");
      expect(source).toContain("avatar_url: profile.avatar_url ?? post.author.avatar_url ?? null");
      expect(source).not.toContain("getProfileByUserId");
      expect(source).not.toContain('from("profiles")');
    }
    expect(post).toContain("echoPreset={isAnonymous ? undefined : author?.echo_preset}");
    expect(post).toContain('publishedListOrigin?: "feed" | "profile"');
    expect(post).not.toContain("deterministicEchoPresetForIdentity");
  });

  it("does not fetch or assign an Echo from an id", () => {
    const avatar = readFileSync(
      join(process.cwd(), "src/components/ui/Avatar.tsx"),
      "utf8",
    );
    expect(avatar).not.toContain("supabase");
    expect(avatar).not.toContain("deterministicEchoPresetForIdentity");
    expect(avatar.match(/useEffect\(/g)).toHaveLength(2);
  });
});
