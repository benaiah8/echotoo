/**
 * Phase A / A.1 — host registry + host-specific ownership eligibility.
 */
import { describe, expect, it, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PUBLISHED_LIST_VIDEO_HOST,
  applyPublishedListVideoHostHideTransition,
  shouldReleasePublishedListVideoOnHostHide,
  __resetPublishedListVideoCoordinatorForTests,
  registerPublishedListVideoHost,
  isPublishedListVideoHostRegistered,
  getRegisteredPublishedListVideoHostIds,
  requestPublishedListVideoOwnership,
  requestPublishedListVideoWarmOwnership,
  getPublishedListVideoOwnerId,
  getPublishedListVideoWarmOwnerId,
  releaseAllPublishedListVideoOwnership,
  evaluatePublishedListPlaybackEligibility,
  publishedListVideoOwnerId,
} from "../publishedMedia";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("shouldReleasePublishedListVideoOnHostHide", () => {
  it("releases only on visible → hidden", () => {
    expect(shouldReleasePublishedListVideoOnHostHide(true, false)).toBe(true);
    expect(shouldReleasePublishedListVideoOnHostHide(false, false)).toBe(false);
    expect(shouldReleasePublishedListVideoOnHostHide(true, true)).toBe(false);
    expect(shouldReleasePublishedListVideoOnHostHide(false, true)).toBe(false);
  });
});

describe("host registry (Phase A.1)", () => {
  beforeEach(() => {
    __resetPublishedListVideoCoordinatorForTests();
  });

  it("mount-visible registers; unregister drops host and releases ownership", () => {
    const unreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.home)).toBe(
      true,
    );
    const claimed = requestPublishedListVideoOwnership({
      ownerId: "p:v",
      hostId: PUBLISHED_LIST_VIDEO_HOST.home,
      onRevoke: () => {},
    });
    expect(claimed).not.toBeNull();
    expect(getPublishedListVideoOwnerId()).toBe("p:v");
    unreg();
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.home)).toBe(
      false,
    );
    expect(getPublishedListVideoOwnerId()).toBeNull();
  });

  it("refcount: StrictMode double-register survives one cleanup", () => {
    const a = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    const b = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    a();
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.home)).toBe(
      true,
    );
    requestPublishedListVideoOwnership({
      ownerId: "p:v",
      hostId: PUBLISHED_LIST_VIDEO_HOST.home,
      onRevoke: () => {},
    });
    expect(getPublishedListVideoOwnerId()).toBe("p:v");
    b();
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.home)).toBe(
      false,
    );
    expect(getPublishedListVideoOwnerId()).toBeNull();
  });

  it("idempotent unregister does not throw", () => {
    const unreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    unreg();
    unreg();
    expect(getRegisteredPublishedListVideoHostIds()).toEqual([]);
  });
});

describe("host-specific claim rejection", () => {
  beforeEach(() => {
    __resetPublishedListVideoCoordinatorForTests();
  });

  it("Home hidden + Profile visible → stale Home ACTIVE/WARM rejected", () => {
    const homeUnreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    requestPublishedListVideoOwnership({
      ownerId: "home:v1",
      hostId: PUBLISHED_LIST_VIDEO_HOST.home,
      onRevoke: () => {},
    });
    homeUnreg();
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated);

    expect(
      requestPublishedListVideoOwnership({
        ownerId: "home:stale",
        hostId: PUBLISHED_LIST_VIDEO_HOST.home,
        onRevoke: () => {},
      }),
    ).toBeNull();
    expect(
      requestPublishedListVideoWarmOwnership({
        ownerId: "home:warm-stale",
        hostId: PUBLISHED_LIST_VIDEO_HOST.home,
        onRevoke: () => {},
      }),
    ).toBeNull();
    expect(getPublishedListVideoOwnerId()).toBeNull();

    const profileClaim = requestPublishedListVideoOwnership({
      ownerId: "profile:v1",
      hostId: PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
      onRevoke: () => {},
    });
    expect(profileClaim).not.toBeNull();
    expect(getPublishedListVideoOwnerId()).toBe("profile:v1");
  });

  it("Profile hidden + Home visible → stale Profile claim rejected", () => {
    const profileUnreg = registerPublishedListVideoHost(
      PUBLISHED_LIST_VIDEO_HOST.profileOther,
    );
    profileUnreg();
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "other:stale",
        hostId: PUBLISHED_LIST_VIDEO_HOST.profileOther,
        onRevoke: () => {},
      }),
    ).toBeNull();
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "home:ok",
        hostId: PUBLISHED_LIST_VIDEO_HOST.home,
        onRevoke: () => {},
      }),
    ).not.toBeNull();
  });

  it("Created hidden + Saved visible → stale Created claim rejected", () => {
    const createdUnreg = registerPublishedListVideoHost(
      PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
    );
    createdUnreg();
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.profileOwnSaved);
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "created:stale",
        hostId: PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
        onRevoke: () => {},
      }),
    ).toBeNull();
    expect(
      requestPublishedListVideoWarmOwnership({
        ownerId: "saved:warm",
        hostId: PUBLISHED_LIST_VIDEO_HOST.profileOwnSaved,
        onRevoke: () => {},
      }),
    ).not.toBeNull();
    expect(getPublishedListVideoWarmOwnerId()).toBe("saved:warm");
  });

  it("missing host ID fails closed for list-media requests", () => {
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "x",
        onRevoke: () => {},
      }),
    ).toBeNull();
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "x",
        hostId: "   ",
        onRevoke: () => {},
      }),
    ).toBeNull();
    expect(
      requestPublishedListVideoWarmOwnership({
        ownerId: "y",
        hostId: null,
        onRevoke: () => {},
      }),
    ).toBeNull();
  });

  it("same-commit style: unregister Home then register Profile leaves Profile eligible", () => {
    const homeUnreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    homeUnreg();
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated);
    expect(getRegisteredPublishedListVideoHostIds()).toEqual([
      PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
    ]);
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "p",
        hostId: PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
        onRevoke: () => {},
      }),
    ).not.toBeNull();
  });

  it("hidden host unregister does not revoke another visible host's ownership", () => {
    const homeUnreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated);
    const profileRevoke = vi.fn();
    requestPublishedListVideoOwnership({
      ownerId: "profile:keep",
      hostId: PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
      onRevoke: profileRevoke,
    });
    expect(getPublishedListVideoOwnerId()).toBe("profile:keep");
    homeUnreg();
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.home)).toBe(
      false,
    );
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated)).toBe(
      true,
    );
    expect(getPublishedListVideoOwnerId()).toBe("profile:keep");
    expect(profileRevoke).not.toHaveBeenCalled();
  });

  it("rapid hide/show: host can reclaim after re-register", () => {
    let unreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    unreg();
    unreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "again",
        hostId: PUBLISHED_LIST_VIDEO_HOST.home,
        onRevoke: () => {},
      }),
    ).not.toBeNull();
    unreg();
  });

  it("pending play after host hide remains ownership-ineligible", () => {
    const unreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    const owner = publishedListVideoOwnerId("p1", "m1");
    requestPublishedListVideoOwnership({
      ownerId: owner,
      hostId: PUBLISHED_LIST_VIDEO_HOST.home,
      onRevoke: () => {},
    });
    unreg();
    const el = {
      getBoundingClientRect: () =>
        ({
          top: 100,
          bottom: 700,
          left: 0,
          right: 390,
          height: 600,
          width: 390,
          x: 0,
          y: 100,
          toJSON: () => ({}),
        }) as DOMRect,
    } as Element;
    const verdict = evaluatePublishedListPlaybackEligibility({
      isListSurface: true,
      isActive: true,
      documentHidden: false,
      postId: "p1",
      mediaKey: "m1",
      visibilityRoot: el,
      viewportHeight: 800,
    });
    expect(verdict.eligible).toBe(false);
    expect(verdict.reason).toBe("owner-mismatch");
  });

  it("legacy true→false helper still releases ownership", () => {
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    requestPublishedListVideoOwnership({
      ownerId: "z",
      hostId: PUBLISHED_LIST_VIDEO_HOST.home,
      onRevoke: () => {},
    });
    const releaseAll = vi.fn(() => releaseAllPublishedListVideoOwnership());
    expect(applyPublishedListVideoHostHideTransition(true, false, releaseAll)).toBe(
      true,
    );
    expect(releaseAll).toHaveBeenCalledTimes(1);
  });
});

describe("Phase A.1 wiring (source)", () => {
  it("Home and Profile hosts pass stable host ids into the lifecycle hook and Posts", () => {
    const home = read("src/sections/home/HomePostsSection.tsx");
    const own = read("src/sections/profile/OwnProfilePostsSection.tsx");
    const other = read("src/sections/profile/OtherProfilePostsSection.tsx");
    const post = read("src/components/Post.tsx");
    const surface = read("src/components/PublishedMediaSurface.tsx");
    expect(home).toContain("PUBLISHED_LIST_VIDEO_HOST.home");
    expect(home).toContain("listVideoHostId={PUBLISHED_LIST_VIDEO_HOST.home}");
    expect(own).toContain("profileOwnCreated");
    expect(own).toContain("profileOwnSaved");
    expect(other).toContain("profileOther");
    expect(post).toContain("listVideoHostId");
    expect(post).not.toMatch(
      /React\.memo\(Post[\s\S]{0,2500}slideshowHostVisible/,
    );
    expect(surface).toContain("hostId: listVideoHostId");
    expect(surface).toContain("if (!claimed)");
  });

  it("Detail path does not use list ownership requests", () => {
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const detailBranch = surface.slice(
      surface.indexOf('if (mode === "detail")'),
      surface.indexOf("function PublishedMediaListSurface"),
    );
    expect(detailBranch).toContain("PublishedMediaCarousel");
    expect(detailBranch).not.toContain("requestPublishedListVideoOwnership");
  });
});
