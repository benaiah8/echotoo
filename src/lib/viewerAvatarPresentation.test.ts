/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "./avatarCache";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
} from "./sessionOwnership";
import {
  LEGACY_VIEWER_AVATAR_URL_KEY,
  LEGACY_VIEWER_DISPLAY_NAME_KEY,
  LEGACY_VIEWER_USER_ID_KEY,
  clearLegacyViewerPresentationKeys,
  publishVerifiedViewerFace,
  readViewerScopedCachedAvatar,
  shouldPersistAvatarUrlToUserCache,
} from "./viewerAvatarPresentation";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const FACE_A = `${USER_A}/avatar/aaa.webp`;
const FACE_B = `${USER_B}/avatar/bbb.webp`;

beforeEach(() => {
  localStorage.clear();
  clearCachedAvatar(USER_A);
  clearCachedAvatar(USER_B);
  __resetSessionOwnershipForTests();
});

describe("readViewerScopedCachedAvatar", () => {
  it("never seeds from unscoped my_avatar_url", () => {
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    expect(readViewerScopedCachedAvatar(USER_B)).toBeNull();
    expect(readViewerScopedCachedAvatar(USER_A)).toBeNull();
  });

  it("returns this user's scoped cache entry only", () => {
    setCachedAvatar(USER_A, FACE_A);
    setCachedAvatar(USER_B, FACE_B);
    expect(readViewerScopedCachedAvatar(USER_A)).toBe(FACE_A);
    expect(readViewerScopedCachedAvatar(USER_B)).toBe(FACE_B);
  });
});

describe("account switch presentation keys", () => {
  it("A managed → B zero-photo: clearing legacy keys drops A's seed", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A, displayName: "A" });
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBe(FACE_A);

    applySessionAuthEvent("SIGNED_OUT", null);
    clearLegacyViewerPresentationKeys();
    applySessionAuthEvent("SIGNED_IN", USER_B);

    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBeNull();
    expect(readViewerScopedCachedAvatar(USER_B)).toBeNull();
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("A zero → B managed: B scoped cache displays without legacy seed", () => {
    setCachedAvatar(USER_B, FACE_B);
    applyBootstrapSession(USER_B);
    expect(readViewerScopedCachedAvatar(USER_B)).toBe(FACE_B);
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    expect(readViewerScopedCachedAvatar(USER_B)).toBe(FACE_B);
  });

  it("does not write legacy my_avatar_url for a non-session user", () => {
    applyBootstrapSession(USER_B);
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A });
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBeNull();
  });

  it("Arch-4B.1: authoritative empty face clears user-keyed cache", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A, displayName: "A" });
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
    publishVerifiedViewerFace({
      userId: USER_A,
      face: null,
      echoOrPresetFace: null,
      displayName: "A",
    });
    expect(getCachedAvatar(USER_A)).toBeNull();
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBeNull();
  });

  it("Arch-4B.1: Echo replacement clears legacy photo URL mirror", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A });
    publishVerifiedViewerFace({
      userId: USER_A,
      face: null,
      echoOrPresetFace: "preset:owl_02",
    });
    expect(getCachedAvatar(USER_A)).toBe("preset:owl_02");
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBeNull();
  });

  it("hard reload with legacy my_avatar_url does not seed B", () => {
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    localStorage.setItem(LEGACY_VIEWER_USER_ID_KEY, USER_A);
    expect(readViewerScopedCachedAvatar(USER_B)).toBeNull();
  });
});

describe("shouldPersistAvatarUrlToUserCache", () => {
  it("blocks viewer chrome (persistUrlToCache false)", () => {
    expect(
      shouldPersistAvatarUrlToUserCache({
        userId: USER_B,
        url: FACE_A,
        persistUrlToCache: false,
      }),
    ).toBe(false);
  });

  it("allows feed/public callers that opt in", () => {
    expect(
      shouldPersistAvatarUrlToUserCache({
        userId: USER_A,
        url: FACE_A,
        persistUrlToCache: true,
      }),
    ).toBe(true);
  });
});

describe("clearLegacyViewerPresentationKeys", () => {
  it("removes avatar, display name, and user id keys", () => {
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    localStorage.setItem(LEGACY_VIEWER_DISPLAY_NAME_KEY, "A");
    localStorage.setItem(LEGACY_VIEWER_USER_ID_KEY, USER_A);
    clearLegacyViewerPresentationKeys();
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_VIEWER_DISPLAY_NAME_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_VIEWER_USER_ID_KEY)).toBeNull();
  });
});

describe("poisoned cache prevention (A URL must not land under B)", () => {
  it("viewer publish for B cannot use A's face via wrong userId arg alone for legacy", () => {
    applyBootstrapSession(USER_B);
    // Mistaken call with A's face but B as session — still writes B's scoped cache
    // if caller passes userId B. Callers must pass the owning user id.
    publishVerifiedViewerFace({ userId: USER_B, face: FACE_A });
    // FACE_A is still a loadable path; ownership of path is not enforced here.
    // BottomTab + Avatar persistUrlToCache=false prevent the switch poison path.
    expect(getCachedAvatar(USER_B)).toBe(FACE_A);
    // Clean: B should only get B's face from verified profile apply.
    clearCachedAvatar(USER_B);
    publishVerifiedViewerFace({ userId: USER_B, face: FACE_B });
    expect(getCachedAvatar(USER_B)).toBe(FACE_B);
  });
});
