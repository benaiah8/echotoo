/**
 * Share/Rating/Group overlay obstruction — pause eligibility without forced play.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __publishedVideoObscuringClaimCountForTests,
  __resetPublishedVideoObscuringOverlayForTests,
  claimPublishedVideoObscuringOverlay,
  isPublishedVideoObscuredByOverlay,
  releasePublishedVideoObscuringOverlay,
  subscribePublishedVideoObscuringOverlay,
} from "./publishedVideoObscuringOverlay";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

beforeEach(() => {
  __resetPublishedVideoObscuringOverlayForTests();
});

describe("publishedVideoObscuringOverlay store", () => {
  it("claim/release toggles obscured and notifies only on change", () => {
    let notifies = 0;
    const unsub = subscribePublishedVideoObscuringOverlay(() => {
      notifies += 1;
    });

    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
    const a = claimPublishedVideoObscuringOverlay("share");
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(notifies).toBe(1);

    const b = claimPublishedVideoObscuringOverlay("rating");
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(notifies).toBe(1); // still obscured — no notify

    releasePublishedVideoObscuringOverlay(a);
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(notifies).toBe(1);

    releasePublishedVideoObscuringOverlay(b);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
    expect(notifies).toBe(2);

    unsub();
  });

  it("StrictMode-style remount does not leak claims", () => {
    const first = claimPublishedVideoObscuringOverlay("share");
    releasePublishedVideoObscuringOverlay(first);
    const second = claimPublishedVideoObscuringOverlay("share");
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(1);
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    releasePublishedVideoObscuringOverlay(second);
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(0);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });

  it("duplicate release is a no-op", () => {
    const id = claimPublishedVideoObscuringOverlay("rating");
    releasePublishedVideoObscuringOverlay(id);
    releasePublishedVideoObscuringOverlay(id);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });

  it("Groups → Create/Manage transition keeps obscured via overlapping claims", () => {
    const groups = claimPublishedVideoObscuringOverlay("source-groups-overlay");
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);

    const create = claimPublishedVideoObscuringOverlay(
      "group-up-active-overlay",
    );
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(2);

    // SourceGroups closes before Create paints — remaining claim keeps pause.
    releasePublishedVideoObscuringOverlay(groups);
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(1);

    releasePublishedVideoObscuringOverlay(create);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });

  it("WelcomeModal claim acquires/releases; overlapping Group claim stays obscured", () => {
    const welcome = claimPublishedVideoObscuringOverlay("welcome-modal");
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(1);

    const groups = claimPublishedVideoObscuringOverlay("source-groups-overlay");
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(2);

    releasePublishedVideoObscuringOverlay(welcome);
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(1);

    releasePublishedVideoObscuringOverlay(groups);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });

  it("chooser + draft dialog overlapping claims stay obscured until both release", () => {
    const chooser = claimPublishedVideoObscuringOverlay("create-chooser-overlay");
    const draft = claimPublishedVideoObscuringOverlay("create-draft-entry-dialog");
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(__publishedVideoObscuringClaimCountForTests()).toBe(2);
    releasePublishedVideoObscuringOverlay(chooser);
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    releasePublishedVideoObscuringOverlay(draft);
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });
});

describe("wiring — Share / Rating / Group / eligibility gates", () => {
  it("Create chooser claims while visible (covers exit animation)", () => {
    const chooser = read("src/components/create/CreateChooserOverlay.tsx");
    expect(chooser).toContain(
      'usePublishedVideoObscuringOverlay(visible, "create-chooser-overlay")',
    );
    expect(chooser).not.toContain(
      'usePublishedVideoObscuringOverlay(open, "create-chooser-overlay")',
    );
  });

  it("Create draft-entry dialog claims while open", () => {
    const draft = read("src/components/create/CreateDraftEntryDialog.tsx");
    expect(draft).toContain(
      'usePublishedVideoObscuringOverlay(open, "create-draft-entry-dialog")',
    );
  });
  it("Share and Rating register obscuring at overlay roots", () => {
    const share = read("src/components/messages/ShareToMessagesDrawer.tsx");
    const rating = read("src/components/ui/PostRatingModal.tsx");
    expect(share).toContain(
      'usePublishedVideoObscuringOverlay(open, "share-to-messages")',
    );
    expect(rating).toContain(
      'usePublishedVideoObscuringOverlay(open, "post-rating-modal")',
    );
    expect(share).not.toMatch(/handleShareClick[\s\S]*claimPublishedVideo/);
    expect(rating).not.toMatch(/onClick[\s\S]*claimPublishedVideo/);
  });

  it("Groups for This Post and Create/Manage Group claim at overlay roots", () => {
    const groups = read("src/components/social/SourceGroupsOverlay.tsx");
    const groupUp = read("src/components/ui/GroupUpActiveOverlay.tsx");
    // obscureHold covers entry/list + BottomDrawer close animation (not raw `open`).
    expect(groups).toContain(
      'usePublishedVideoObscuringOverlay(obscureHold, "source-groups-overlay")',
    );
    expect(groupUp).toContain(
      'usePublishedVideoObscuringOverlay(sheetOpen, "group-up-active-overlay")',
    );
    // Roots only — not People deck / action buttons.
    expect(groups).not.toContain("GroupUpDeckBody");
    expect(groupUp).not.toContain("GroupUpDeckBody");
    expect(read("src/components/ui/GroupUpActionButton.tsx")).not.toContain(
      "usePublishedVideoObscuringOverlay",
    );
  });

  it("WelcomeModal claims while isOpen, before early return", () => {
    const welcome = read("src/components/ui/WelcomeModal.tsx");
    expect(welcome).toContain(
      'from "../../lib/publishedMedia"',
    );
    expect(welcome).toContain(
      'usePublishedVideoObscuringOverlay(isOpen, "welcome-modal")',
    );
    const hookIdx = welcome.indexOf(
      'usePublishedVideoObscuringOverlay(isOpen, "welcome-modal")',
    );
    const earlyReturnIdx = welcome.indexOf("if (!isOpen) return null");
    expect(hookIdx).toBeGreaterThan(-1);
    expect(earlyReturnIdx).toBeGreaterThan(hookIdx);
    // Close / website / policy paths unchanged.
    expect(welcome).toContain('onClose("x")');
    expect(welcome).toContain('onClose("got-it")');
    expect(welcome).toContain("markWebWebsiteIntent");
    expect(welcome).toContain("handleViewWebsiteClick");
  });

  it("list gates ACTIVE only; warm path and coordinator untouched", () => {
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const coord = read(
      "src/lib/publishedMedia/publishedListVideoCoordinator.ts",
    );
    expect(surface).toContain("isPublishedVideoObscuredByOverlay");
    expect(surface).toContain(
      "shouldOwnActive = policyShouldOwnActive && !obscuredByOverlay",
    );
    expect(surface).toContain("requestPublishedListVideoWarmOwnership");
    expect(coord).not.toContain("Obscuring");
    expect(coord).not.toContain("obscur");
  });

  it("detail gates isActive like fullscreen; no forced play on close", () => {
    const carousel = read("src/components/detail/PublishedMediaCarousel.tsx");
    expect(carousel).toContain("!obscuredByOverlay");
    expect(carousel).toContain("!fullscreenOpen && !obscuredByOverlay");
    expect(carousel).not.toContain(".play()");
    const share = read("src/components/messages/ShareToMessagesDrawer.tsx");
    const rating = read("src/components/ui/PostRatingModal.tsx");
    expect(share).not.toContain("video.play");
    expect(rating).not.toContain("video.play");
    expect(share).not.toContain("setPublishedVideoSoundPreferenceMuted");
    expect(rating).not.toContain("setPublishedVideoSoundPreferenceMuted");
  });

  it("Filters, People filters, and Activities claim the shared pause", () => {
    expect(read("src/components/home/HomeFiltersOverlay.tsx")).toContain(
      'usePublishedVideoObscuringOverlay(open, "home-filters-overlay")',
    );
    expect(read("src/pages/people/PeopleFilterSheet.tsx")).toContain(
      'usePublishedVideoObscuringOverlay(open, "people-filter-sheet")',
    );
    expect(read("src/components/messages/ActivitiesOverlay.tsx")).toContain(
      'usePublishedVideoObscuringOverlay(presented, "activities-overlay")',
    );
    expect(read("src/components/discovery/DiscoveryLocationSheet.tsx")).toContain(
      'usePublishedVideoObscuringOverlay(open, "discovery-location-sheet")',
    );
    expect(read("src/components/discovery/InviteFriendsSheet.tsx")).toContain(
      'usePublishedVideoObscuringOverlay(open, "invite-friends-sheet")',
    );
  });

  it("hook is event-driven (open effect only) — no timers/IO/polling", () => {
    const hook = read(
      "src/lib/publishedMedia/usePublishedVideoObscuringOverlay.ts",
    );
    const store = read(
      "src/lib/publishedMedia/publishedVideoObscuringOverlay.ts",
    );
    expect(hook).toContain("claimPublishedVideoObscuringOverlay");
    expect(hook).toContain("releasePublishedVideoObscuringOverlay");
    expect(hook).not.toContain("setInterval");
    expect(hook).not.toContain("setTimeout");
    expect(hook).not.toContain("IntersectionObserver");
    expect(hook).not.toContain("addEventListener");
    expect(store).not.toContain("setInterval");
    expect(store).not.toContain("IntersectionObserver");
    expect(store).not.toContain("querySelector");
  });
});
