/**
 * MediaCarousel autoplay IntersectionObserver + Phase A.2 host-registry eligibility.
 */
import { describe, expect, it, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PUBLISHED_LIST_VIDEO_HOST,
  __resetPublishedListVideoCoordinatorForTests,
  __resetPublishedVideoObscuringOverlayForTests,
  registerPublishedListVideoHost,
  isPublishedListVideoHostEligibleForMedia,
  isPublishedListVideoHostRegistered,
  subscribePublishedListVideoHostRegistration,
  requestPublishedListVideoOwnership,
  getPublishedListVideoOwnerId,
  claimPublishedVideoObscuringOverlay,
  releasePublishedVideoObscuringOverlay,
  isPublishedVideoObscuredByOverlay,
} from "./publishedMedia";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("MediaCarousel hostVisible autoplay IO (source)", () => {
  const carousel = read("components/MediaCarousel.tsx");
  const post = read("components/Post.tsx");

  it("keeps hostVisible optional with default true for existing callers", () => {
    expect(carousel).toContain("hostVisible?: boolean");
    expect(carousel).toContain("hostVisible = true");
  });

  it("gates autoplay IntersectionObserver on hostVisible, hostEligible, and !obscured", () => {
    expect(carousel).toContain("new IntersectionObserver");
    expect(carousel).toContain("!hostEligible");
    expect(carousel).toContain("obscuredByOverlay");
    expect(carousel).toContain("hostEligible,");
    expect(carousel).toContain("obscuredByOverlay,");
    expect(carousel).toContain("shouldAutoplay,");
    expect(carousel).toContain("return () => {");
    expect(carousel).toContain("observer.disconnect()");
  });

  it("preserves autoplay playback gate and thresholds with hostEligible + obscuring", () => {
    expect(carousel).toContain("hostVisible &&");
    expect(carousel).toContain("hostEligible &&");
    expect(carousel).toContain("!obscuredByOverlay &&");
    expect(carousel).toContain("docVisible &&");
    expect(carousel).toContain("inViewport");
    expect(carousel).toContain('rootMargin: "50px"');
    expect(carousel).toContain("threshold: 0.01");
    expect(carousel).toContain("swiper.autoplay.start()");
    expect(carousel).toContain("swiper.autoplay.stop()");
  });

  it("does not clear slide index on host visibility changes", () => {
    // Index reset remains tied to swiper instance key only.
    expect(carousel).toMatch(
      /setIndex\(0\);\s*setAutoplayStopped\(false\);\s*\}, \[swiperInstanceKey\]\);/,
    );
    expect(carousel).not.toMatch(/setIndex\(0\);\s*\}, \[hostVisible/);
    expect(carousel).not.toMatch(/hostEligible[\s\S]{0,80}setIndex\(0\)/);
    expect(carousel).not.toMatch(/hostVisible[\s\S]{0,80}setIndex\(0\)/);
  });

  it("Home Post still passes slideshowHostVisible and listVideoHostId into MediaCarousel", () => {
    expect(post).toContain("<MediaCarousel");
    expect(post).toContain("hostVisible={slideshowHostVisible}");
    expect(post).toContain("listVideoHostId={listVideoHostId}");
    expect(post).toContain("autoplay={images.length > 1}");
  });

  it("subscribes to host registry + obscuring without ownership or ProgressiveFeed edits", () => {
    expect(carousel).toContain("useSyncExternalStore");
    expect(carousel).toContain("subscribePublishedListVideoHostRegistration");
    expect(carousel).toContain("isPublishedListVideoHostEligibleForMedia");
    expect(carousel).toContain("subscribePublishedVideoObscuringOverlay");
    expect(carousel).toContain("isPublishedVideoObscuredByOverlay");
    expect(carousel).not.toContain("requestPublishedListVideoOwnership");
    expect(carousel).not.toContain("BOTTOM_TAB");
    expect(post).not.toMatch(
      /React\.memo\(Post[\s\S]{0,2500}slideshowHostVisible/,
    );
    expect(carousel).not.toContain("ProgressiveFeed");
    const ioBlock = carousel.slice(
      carousel.indexOf("Autoplay viewport IO only while"),
      carousel.indexOf("const nonAutoplayRewind"),
    );
    expect(ioBlock).not.toContain("setTimeout");
    expect(ioBlock).not.toContain("setInterval");
    expect(ioBlock).not.toContain("preloadImages");
  });

  it("Detail/Create MediaCarousel callers omit listVideoHostId; autoplay stays off", () => {
    const detail = read("components/detail/PostDetailBody.tsx");
    const create = read("components/create/CreateFinalizeHeroMedia.tsx");
    const detailCarousel = detail.slice(
      detail.indexOf("<MediaCarousel"),
      detail.indexOf("<MediaCarousel") + 500,
    );
    expect(detailCarousel).not.toContain("listVideoHostId");
    expect(detailCarousel).toContain("autoplay={false}");
    expect(create).toContain("<MediaCarousel");
    expect(create).not.toContain("listVideoHostId");
    expect(create).toContain("autoplay={false}");
  });
});

describe("Phase A.2 host registration subscription", () => {
  beforeEach(() => {
    __resetPublishedListVideoCoordinatorForTests();
  });

  it("notifies only on registered↔unregistered (not mid-refcount)", () => {
    const listener = vi.fn();
    const unsub = subscribePublishedListVideoHostRegistration(listener);
    const a = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(listener).toHaveBeenCalledTimes(1);
    const b = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(listener).toHaveBeenCalledTimes(1);
    a();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.home)).toBe(
      true,
    );
    b();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(isPublishedListVideoHostRegistered(PUBLISHED_LIST_VIDEO_HOST.home)).toBe(
      false,
    );
    unsub();
  });

  it("Home hidden + Profile visible → Home media ineligible; Profile eligible", () => {
    const homeUnreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(
      isPublishedListVideoHostEligibleForMedia(PUBLISHED_LIST_VIDEO_HOST.home),
    ).toBe(true);
    homeUnreg();
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated);
    expect(
      isPublishedListVideoHostEligibleForMedia(PUBLISHED_LIST_VIDEO_HOST.home),
    ).toBe(false);
    expect(
      isPublishedListVideoHostEligibleForMedia(
        PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
      ),
    ).toBe(true);
  });

  it("Profile hidden + Home visible → Profile media ineligible", () => {
    const profileUnreg = registerPublishedListVideoHost(
      PUBLISHED_LIST_VIDEO_HOST.profileOther,
    );
    profileUnreg();
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(
      isPublishedListVideoHostEligibleForMedia(PUBLISHED_LIST_VIDEO_HOST.profileOther),
    ).toBe(false);
    expect(
      isPublishedListVideoHostEligibleForMedia(PUBLISHED_LIST_VIDEO_HOST.home),
    ).toBe(true);
  });

  it("Created hidden + Saved visible → Created media ineligible", () => {
    const createdUnreg = registerPublishedListVideoHost(
      PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
    );
    createdUnreg();
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.profileOwnSaved);
    expect(
      isPublishedListVideoHostEligibleForMedia(
        PUBLISHED_LIST_VIDEO_HOST.profileOwnCreated,
      ),
    ).toBe(false);
    expect(
      isPublishedListVideoHostEligibleForMedia(
        PUBLISHED_LIST_VIDEO_HOST.profileOwnSaved,
      ),
    ).toBe(true);
  });

  it("missing hostId fails open for non-list consumers", () => {
    expect(isPublishedListVideoHostEligibleForMedia(null)).toBe(true);
    expect(isPublishedListVideoHostEligibleForMedia(undefined)).toBe(true);
    expect(isPublishedListVideoHostEligibleForMedia("")).toBe(true);
    expect(isPublishedListVideoHostEligibleForMedia("   ")).toBe(true);
  });

  it("ACTIVE/WARM ownership semantics unchanged by host registration emits", () => {
    const listener = vi.fn();
    subscribePublishedListVideoHostRegistration(listener);
    const unreg = registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(listener).toHaveBeenCalled();
    const claimed = requestPublishedListVideoOwnership({
      ownerId: "p:v",
      hostId: PUBLISHED_LIST_VIDEO_HOST.home,
      onRevoke: () => {},
    });
    expect(claimed).not.toBeNull();
    expect(getPublishedListVideoOwnerId()).toBe("p:v");
    unreg();
    expect(getPublishedListVideoOwnerId()).toBeNull();
    expect(
      requestPublishedListVideoOwnership({
        ownerId: "stale",
        hostId: PUBLISHED_LIST_VIDEO_HOST.home,
        onRevoke: () => {},
      }),
    ).toBeNull();
  });
});

describe("Create chooser / draft obscuring ↔ carousel + ACTIVE gate", () => {
  beforeEach(() => {
    __resetPublishedListVideoCoordinatorForTests();
    __resetPublishedVideoObscuringOverlayForTests();
  });

  it("chooser claim obscures media while host stays registered (Surface ACTIVE gate)", () => {
    registerPublishedListVideoHost(PUBLISHED_LIST_VIDEO_HOST.home);
    expect(
      isPublishedListVideoHostEligibleForMedia(PUBLISHED_LIST_VIDEO_HOST.home),
    ).toBe(true);
    const claim = claimPublishedVideoObscuringOverlay("create-chooser-overlay");
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    // Host remains — A.1 ownership still allowed at coordinator level; Surface
    // AND !obscuredByOverlay blocks ACTIVE. Warm path left untouched.
    const warmish = requestPublishedListVideoOwnership({
      ownerId: "still-claimable",
      hostId: PUBLISHED_LIST_VIDEO_HOST.home,
      onRevoke: () => {},
    });
    expect(warmish).not.toBeNull();
    releasePublishedVideoObscuringOverlay(claim);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });

  it("draft dialog claim obscures; release restores clear state", () => {
    const claim = claimPublishedVideoObscuringOverlay("create-draft-entry-dialog");
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    releasePublishedVideoObscuringOverlay(claim);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });
});
