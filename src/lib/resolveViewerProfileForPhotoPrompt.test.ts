import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCachedViewerProfileForPhotoPrompt } from "./resolveViewerProfileForPhotoPrompt";

const USER_ID = "user-cache-test";
const PROFILE_ID = "profile-cache-test";

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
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

describe("getCachedViewerProfileForPhotoPrompt", () => {
  it("returns null when cache is empty", () => {
    expect(getCachedViewerProfileForPhotoPrompt(USER_ID)).toBeNull();
  });

  it("returns cached profile_photos without async fetch", () => {
    storage.set("my_profile_id", PROFILE_ID);
    storage.set(
      "profile_cache",
      JSON.stringify({
        [PROFILE_ID]: {
          id: PROFILE_ID,
          user_id: USER_ID,
          profile_photos: ["a.jpg", "b.jpg"],
          profile_photos_known: true,
          timestamp: Date.now(),
        },
      }),
    );

    const profile = getCachedViewerProfileForPhotoPrompt(USER_ID);
    expect(profile).toEqual({
      profileId: PROFILE_ID,
      userId: USER_ID,
      photos: ["a.jpg", "b.jpg"],
    });
  });

  it("returns authoritative empty photos when known", () => {
    storage.set("my_profile_id", PROFILE_ID);
    storage.set(
      "profile_cache",
      JSON.stringify({
        [PROFILE_ID]: {
          id: PROFILE_ID,
          user_id: USER_ID,
          profile_photos: [],
          profile_photos_known: true,
          timestamp: Date.now(),
        },
      }),
    );

    expect(getCachedViewerProfileForPhotoPrompt(USER_ID)).toEqual({
      profileId: PROFILE_ID,
      userId: USER_ID,
      photos: [],
    });
  });

  it("returns null for thin primes that omit authoritative photos", () => {
    storage.set(
      "profile_cache",
      JSON.stringify({
        [PROFILE_ID]: {
          id: PROFILE_ID,
          user_id: USER_ID,
          profile_photos: [],
          profile_photos_known: false,
          timestamp: Date.now(),
        },
      }),
    );
    expect(getCachedViewerProfileForPhotoPrompt(USER_ID)).toBeNull();
  });
});
