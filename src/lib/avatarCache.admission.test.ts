/**
 * @vitest-environment jsdom
 *
 * Arch-1B: semantic avatar_cache admission and preload gates.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCachedAvatar,
  getCachedAvatar,
  preloadAvatar,
  setCachedAvatar,
} from "./avatarCache";
import {
  isAdmissibleAvatarCacheValue,
  isPreloadableAvatarFace,
  isResolvedAvatarPresetAssetUrl,
} from "./avatarDisplayUrl";
import { getAvatarPresetUrl } from "./avatarPresets";
import {
  clearLegacyViewerPresentationKeys,
  publishVerifiedViewerFace,
  readViewerScopedCachedAvatar,
} from "./viewerAvatarPresentation";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
} from "./sessionOwnership";
import { resolveCachedProfilePhotosKnown } from "./profileCache";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import { getAvatarPresets } from "./avatarPresets";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const MANAGED = `${USER_A}/avatar/aaa.webp`;
const MANAGED_B = `${USER_B}/avatar/bbb.webp`;
const LEGACY_HTTPS = "https://cdn.example.com/face.webp";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const firstPreset = getAvatarPresets()[0];
const ECHO = firstPreset ? `preset:${firstPreset.id}` : "preset:owl_01";
const MALFORMED = "not-a-path";
const EMPTY = "   ";

function readRawEntry(userId: string): { url: string; timestamp: number } | null {
  try {
    const raw = localStorage.getItem("avatar_cache");
    if (!raw) return null;
    const cache = JSON.parse(raw) as Record<
      string,
      { url: string; timestamp: number }
    >;
    return cache[userId] ?? null;
  } catch {
    return null;
  }
}

describe("isAdmissibleAvatarCacheValue / preload gate", () => {
  it("admits managed path, legacy HTTPS, and resolvable Echo token", () => {
    expect(isAdmissibleAvatarCacheValue(MANAGED)).toBe(true);
    expect(isAdmissibleAvatarCacheValue(LEGACY_HTTPS)).toBe(true);
    expect(isAdmissibleAvatarCacheValue(ECHO)).toBe(
      Boolean(getAvatarPresetUrl(ECHO)),
    );
  });

  it("rejects Google, empty, malformed, and resolved bundled asset URLs", () => {
    expect(isAdmissibleAvatarCacheValue(GOOGLE)).toBe(false);
    expect(isAdmissibleAvatarCacheValue(EMPTY)).toBe(false);
    expect(isAdmissibleAvatarCacheValue("")).toBe(false);
    expect(isAdmissibleAvatarCacheValue(null)).toBe(false);
    expect(isAdmissibleAvatarCacheValue(MALFORMED)).toBe(false);

    const resolved = getAvatarPresetUrl(ECHO);
    if (resolved) {
      expect(isResolvedAvatarPresetAssetUrl(resolved)).toBe(true);
      expect(isAdmissibleAvatarCacheValue(resolved)).toBe(false);
    }
  });

  it("preloadable faces are loadable photos only — not Echo or Google", () => {
    expect(isPreloadableAvatarFace(MANAGED)).toBe(true);
    expect(isPreloadableAvatarFace(LEGACY_HTTPS)).toBe(true);
    expect(isPreloadableAvatarFace(ECHO)).toBe(false);
    expect(isPreloadableAvatarFace(GOOGLE)).toBe(false);
  });
});

describe("setCachedAvatar admission", () => {
  beforeEach(() => {
    localStorage.clear();
    clearCachedAvatar(USER_A);
    clearCachedAvatar(USER_B);
  });

  it("admits managed uploaded-photo path", () => {
    setCachedAvatar(USER_A, MANAGED);
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
  });

  it("admits supported legacy HTTPS", () => {
    setCachedAvatar(USER_A, LEGACY_HTTPS);
    expect(getCachedAvatar(USER_A)).toBe(LEGACY_HTTPS);
  });

  it("admits valid Echo preset token", () => {
    if (!getAvatarPresetUrl(ECHO)) return;
    setCachedAvatar(USER_A, ECHO);
    expect(getCachedAvatar(USER_A)).toBe(ECHO);
  });

  it("rejects Google OAuth URL", () => {
    setCachedAvatar(USER_A, GOOGLE);
    expect(getCachedAvatar(USER_A)).toBeNull();
  });

  it("rejects malformed / unsupported URL", () => {
    setCachedAvatar(USER_A, MALFORMED);
    expect(getCachedAvatar(USER_A)).toBeNull();
  });

  it("rejects resolved bundled asset URL as semantic token", () => {
    const resolved = getAvatarPresetUrl(ECHO);
    if (!resolved) return;
    setCachedAvatar(USER_A, resolved);
    expect(getCachedAvatar(USER_A)).toBeNull();
  });

  it("invalid write does not overwrite a valid cached photo", () => {
    setCachedAvatar(USER_A, MANAGED);
    const before = readRawEntry(USER_A);
    expect(before?.url).toBe(MANAGED);

    setCachedAvatar(USER_A, GOOGLE);
    const after = readRawEntry(USER_A);
    expect(after?.url).toBe(MANAGED);
    expect(after?.timestamp).toBe(before?.timestamp);
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
  });

  it("invalid write does not overwrite a valid Echo preset", () => {
    if (!getAvatarPresetUrl(ECHO)) return;
    setCachedAvatar(USER_A, ECHO);
    const before = readRawEntry(USER_A);

    setCachedAvatar(USER_A, GOOGLE);
    const after = readRawEntry(USER_A);
    expect(after?.url).toBe(ECHO);
    expect(after?.timestamp).toBe(before?.timestamp);
  });

  it("invalid write does not refresh existing TTL", () => {
    setCachedAvatar(USER_A, MANAGED);
    const before = readRawEntry(USER_A)!;
    vi.useFakeTimers();
    vi.advanceTimersByTime(60_000);
    setCachedAvatar(USER_A, GOOGLE);
    const after = readRawEntry(USER_A)!;
    expect(after.timestamp).toBe(before.timestamp);
    vi.useRealTimers();
  });

  it("valid warm-cache read remains functional", () => {
    setCachedAvatar(USER_A, MANAGED);
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
  });

  it("cache expiration still behaves correctly", () => {
    setCachedAvatar(USER_A, MANAGED);
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
    vi.useFakeTimers();
    // Base TTL is 24h; advance past any connection multiplier (≤ ~3x typically)
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 * 8);
    expect(getCachedAvatar(USER_A)).toBeNull();
    vi.useRealTimers();
  });
});

describe("preloadAvatar", () => {
  let ImageMock: ReturnType<typeof vi.fn>;
  let lastSrc: string | undefined;

  beforeEach(() => {
    lastSrc = undefined;
    ImageMock = vi.fn(function MockImage(this: { src: string }) {
      Object.defineProperty(this, "src", {
        set(v: string) {
          lastSrc = v;
        },
        get() {
          return lastSrc ?? "";
        },
      });
    });
    vi.stubGlobal("Image", ImageMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Google URL does not trigger new Image().src", () => {
    preloadAvatar(GOOGLE);
    expect(ImageMock).not.toHaveBeenCalled();
    expect(lastSrc).toBeUndefined();
  });

  it("Echo token does not trigger remote-photo preload", () => {
    preloadAvatar(ECHO);
    expect(ImageMock).not.toHaveBeenCalled();
  });

  it("valid photo preload still operates", () => {
    preloadAvatar(MANAGED);
    expect(ImageMock).toHaveBeenCalledTimes(1);
    expect(typeof lastSrc).toBe("string");
    expect(lastSrc!.length).toBeGreaterThan(0);
    expect(lastSrc).not.toContain("googleusercontent");
  });
});

describe("feed hydration cannot seed rejected Google URL", () => {
  beforeEach(() => {
    localStorage.clear();
    clearCachedAvatar(USER_A);
  });

  it("repeated setCachedAvatar with Google leaves cache empty / prior valid intact", () => {
    for (let i = 0; i < 5; i++) {
      setCachedAvatar(USER_A, GOOGLE);
    }
    expect(getCachedAvatar(USER_A)).toBeNull();

    setCachedAvatar(USER_A, MANAGED);
    for (let i = 0; i < 5; i++) {
      setCachedAvatar(USER_A, GOOGLE);
    }
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
  });
});

describe("viewer-scoped caching and cross-account isolation", () => {
  beforeEach(() => {
    localStorage.clear();
    clearCachedAvatar(USER_A);
    clearCachedAvatar(USER_B);
    clearLegacyViewerPresentationKeys();
    __resetSessionOwnershipForTests();
  });

  it("viewer-scoped caching remains intact for loadable faces", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({
      userId: USER_A,
      face: MANAGED,
      displayName: "A",
    });
    expect(readViewerScopedCachedAvatar(USER_A)).toBe(MANAGED);
    expect(readViewerScopedCachedAvatar(USER_B)).toBeNull();
  });

  it("account A cannot poison account B via distinct userId keys", () => {
    setCachedAvatar(USER_A, MANAGED);
    setCachedAvatar(USER_B, GOOGLE);
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
    expect(getCachedAvatar(USER_B)).toBeNull();
    setCachedAvatar(USER_B, MANAGED_B);
    expect(getCachedAvatar(USER_B)).toBe(MANAGED_B);
    expect(getCachedAvatar(USER_A)).toBe(MANAGED);
  });
});

describe("Phase C / thin-prime contracts unchanged by admission", () => {
  it("thin profile primes remain UNKNOWN via resolveCachedProfilePhotosKnown", () => {
    expect(
      resolveCachedProfilePhotosKnown({
        profile_photos: [],
        profile_photos_known: false,
      }),
    ).toBe(false);
    expect(
      resolveCachedProfilePhotosKnown({
        profile_photos: [],
      }),
    ).toBe(false);
  });

  it("Phase C managed-own eligibility still rejects Google / Echo", () => {
    expect(hasManagedOwnUploadedProfilePhoto([GOOGLE], USER_A)).toBe(false);
    expect(hasManagedOwnUploadedProfilePhoto([ECHO], USER_A)).toBe(false);
    expect(hasManagedOwnUploadedProfilePhoto([MANAGED], USER_A)).toBe(true);
  });
});
