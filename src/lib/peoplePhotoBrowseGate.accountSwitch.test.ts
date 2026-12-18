/**
 * A → B → A Discover photo-gate regression (user-reported sequence).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindPeoplePhotoBrowseGateViewer,
  clearPeoplePhotoBrowseGate,
  getPeoplePhotoBrowseGateSnapshot,
  isPeoplePhotoBrowseRequired,
  noteDiscoverBrowseScroll,
  syncPeoplePhotoBrowseGateWithEligibility,
} from "./peoplePhotoBrowseGate";
import {
  resolveViewerPhotoEligibility,
} from "./peoplePhotoPromptPolicy";
import { setCachedProfile, clearCachedProfile } from "./profileCache";
import { runPreviousAccountCleanup } from "./sessionIsolation";
import { rememberViewerIdentity } from "./viewerIdentity";
import {
  __resetSessionOwnershipForTests,
  applySessionAuthEvent,
} from "./sessionOwnership";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROFILE_A = "profile-aaaa-aaaa-4aaa-8aaa-aaaaaaaa";
const PROFILE_B = "profile-bbbb-bbbb-4bbb-8bbb-bbbbbbbb";
const PHOTO_A = `${USER_A}/avatar/photo-a.webp`;
const PHOTO_B = `${USER_B}/avatar/photo-b.webp`;

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  clearPeoplePhotoBrowseGate();
  __resetSessionOwnershipForTests();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => storage.clear(),
    key: () => null,
    length: 0,
  });
});

function signIn(userId: string, profileId: string): void {
  applySessionAuthEvent("SIGNED_IN", userId);
  rememberViewerIdentity(userId, profileId);
}

function seedAuthoritativeProfile(
  userId: string,
  profileId: string,
  photos: string[],
): void {
  signIn(userId, profileId);
  setCachedProfile({
    id: profileId,
    user_id: userId,
    username: null,
    display_name: null,
    avatar_url: null,
    profile_photos: photos,
    bio: null,
    xp: null,
    member_no: null,
    instagram_url: null,
    tiktok_url: null,
    telegram_url: null,
  });
}

/** Thin feed/list prime — omits profile_photos (must stay UNKNOWN). */
function thinPrimeProfile(userId: string, profileId: string): void {
  setCachedProfile({
    id: profileId,
    user_id: userId,
    username: null,
    display_name: "Thin",
    avatar_url: null,
    bio: null,
    xp: null,
    instagram_url: null,
    tiktok_url: null,
    telegram_url: null,
  });
}

function scrollPastThreshold(userId: string): boolean {
  noteDiscoverBrowseScroll({
    userId,
    deltaPx: 500,
    viewportHeightPx: 800,
    allow: true,
  });
  return noteDiscoverBrowseScroll({
    userId,
    deltaPx: 400,
    viewportHeightPx: 800,
    allow: true,
  });
}

function simulateLogout(): void {
  // App order: session fence first, then cleanup while binding still names the prior user.
  applySessionAuthEvent("SIGNED_OUT", null);
  runPreviousAccountCleanup();
  bindPeoplePhotoBrowseGateViewer(null);
}

describe("peoplePhotoBrowseGate — A→B→A account switch (reported bug)", () => {
  it("A eligible → B no-photo required → B uploads → A eligible again, no requirement", () => {
    // 1–3. A eligible, Discover unrestricted
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(resolveViewerPhotoEligibility(USER_A)).toBe("eligible");
    expect(scrollPastThreshold(USER_A)).toBe(false);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);

    // 4. Logout A
    simulateLogout();
    expect(getPeoplePhotoBrowseGateSnapshot()).toEqual({
      userId: null,
      required: false,
    });

    // 5–6. B no-photo, browse to required
    seedAuthoritativeProfile(USER_B, PROFILE_B, []);
    bindPeoplePhotoBrowseGateViewer(USER_B);
    expect(resolveViewerPhotoEligibility(USER_B)).toBe("no-photo");
    expect(scrollPastThreshold(USER_B)).toBe(true);
    expect(isPeoplePhotoBrowseRequired(USER_B)).toBe(true);
    expect(getPeoplePhotoBrowseGateSnapshot()).toEqual({
      userId: USER_B,
      required: true,
    });

    // 7. B uploads qualifying photo → ELIGIBLE, requirement closes
    seedAuthoritativeProfile(USER_B, PROFILE_B, [PHOTO_B]);
    syncPeoplePhotoBrowseGateWithEligibility(USER_B);
    expect(resolveViewerPhotoEligibility(USER_B)).toBe("eligible");
    expect(isPeoplePhotoBrowseRequired(USER_B)).toBe(false);

    // 8. Logout B
    simulateLogout();

    // 9–11. A returns with qualifying photo — must NOT inherit B's gate
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    syncPeoplePhotoBrowseGateWithEligibility(USER_A);
    expect(resolveViewerPhotoEligibility(USER_A)).toBe("eligible");
    expect(getPeoplePhotoBrowseGateSnapshot().required).toBe(false);
    expect(scrollPastThreshold(USER_A)).toBe(false);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
  });

  it("thin prime after logout does not become false NO-PHOTO for A", () => {
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    simulateLogout();

    seedAuthoritativeProfile(USER_B, PROFILE_B, []);
    bindPeoplePhotoBrowseGateViewer(USER_B);
    scrollPastThreshold(USER_B);
    simulateLogout();

    // A returns: cache empty, then a thin prime (feed prefetch) lands first.
    thinPrimeProfile(USER_A, PROFILE_A);
    expect(resolveViewerPhotoEligibility(USER_A)).toBe("unknown");
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(scrollPastThreshold(USER_A)).toBe(false);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);

    // Authoritative hydration restores ELIGIBLE.
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    syncPeoplePhotoBrowseGateWithEligibility(USER_A);
    expect(resolveViewerPhotoEligibility(USER_A)).toBe("eligible");
    expect(scrollPastThreshold(USER_A)).toBe(false);
  });

  it("A no-photo → B eligible does not inherit required", () => {
    seedAuthoritativeProfile(USER_A, PROFILE_A, []);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(scrollPastThreshold(USER_A)).toBe(true);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(true);

    simulateLogout();
    seedAuthoritativeProfile(USER_B, PROFILE_B, [PHOTO_B]);
    bindPeoplePhotoBrowseGateViewer(USER_B);
    expect(resolveViewerPhotoEligibility(USER_B)).toBe("eligible");
    expect(isPeoplePhotoBrowseRequired(USER_B)).toBe(false);
    expect(getPeoplePhotoBrowseGateSnapshot().required).toBe(false);
    expect(scrollPastThreshold(USER_B)).toBe(false);
  });

  it("B profile update after A authenticates does not overwrite A", () => {
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(resolveViewerPhotoEligibility(USER_A)).toBe("eligible");

    // Stale B write (wrong user) — eligibility for A unchanged.
    seedAuthoritativeProfile(USER_B, PROFILE_B, []);
    syncPeoplePhotoBrowseGateWithEligibility(USER_B);
    expect(resolveViewerPhotoEligibility(USER_A)).toBe("eligible");
    expect(scrollPastThreshold(USER_A)).toBe(false);
  });

  it("rapid A→B→A keeps independent latches", () => {
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    bindPeoplePhotoBrowseGateViewer(USER_A);
    bindPeoplePhotoBrowseGateViewer(USER_B);
    seedAuthoritativeProfile(USER_B, PROFILE_B, []);
    bindPeoplePhotoBrowseGateViewer(USER_B);
    scrollPastThreshold(USER_B);
    expect(isPeoplePhotoBrowseRequired(USER_B)).toBe(true);

    bindPeoplePhotoBrowseGateViewer(USER_A);
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    syncPeoplePhotoBrowseGateWithEligibility(USER_A);
    expect(isPeoplePhotoBrowseRequired(USER_A)).toBe(false);
    expect(getPeoplePhotoBrowseGateSnapshot()).toEqual({
      userId: USER_A,
      required: false,
    });
  });

  it("confirmed zero-photo B still gates after threshold", () => {
    seedAuthoritativeProfile(USER_B, PROFILE_B, []);
    bindPeoplePhotoBrowseGateViewer(USER_B);
    expect(resolveViewerPhotoEligibility(USER_B)).toBe("no-photo");
    expect(scrollPastThreshold(USER_B)).toBe(true);
    expect(isPeoplePhotoBrowseRequired(USER_B)).toBe(true);
  });

  it("clearing profile cache leaves UNKNOWN, not NO-PHOTO", () => {
    seedAuthoritativeProfile(USER_A, PROFILE_A, [PHOTO_A]);
    clearCachedProfile(PROFILE_A);
    expect(resolveViewerPhotoEligibility(USER_A)).toBe("unknown");
    bindPeoplePhotoBrowseGateViewer(USER_A);
    expect(scrollPastThreshold(USER_A)).toBe(false);
  });
});
