/**
 * @vitest-environment jsdom
 * Arch-4B.2: selective Home feed invalidation for profile:updated.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "./avatarCache";
import { dataCache } from "./dataCache";
import {
  clearAllPersistedHomeFeeds,
  readPersistedHomeFeed,
  writePersistedHomeFeed,
} from "./homeFeedListCache";
import {
  classifyProfileUpdateFeedInvalidation,
  invalidateCachesAfterProfileDisplayUpdate,
  parseProfileAuthorDisplayPayload,
  patchPostAuthorForProfileUpdate,
} from "./profileAuthorSync";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import {
  buildProfileIdentityCachePayload,
  publishProfileIdentityToCaches,
  type ProfileIdentityRow,
} from "./publishProfileIdentityRow";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
} from "./sessionOwnership";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROFILE_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const FACE_A = `${USER_A}/avatar/face-a.webp`;
const FACE_A2 = `${USER_A}/avatar/face-a2.webp`;
const ECHO = "preset:owl_05";
const FEED_KEY = "feed:all:::::::guest";

beforeEach(() => {
  localStorage.clear();
  clearCachedAvatar(USER_A);
  clearCachedAvatar(USER_B);
  clearAllPersistedHomeFeeds();
  __resetSessionOwnershipForTests();
  applyBootstrapSession(USER_A);
});

function seedHomePersist(): void {
  writePersistedHomeFeed(FEED_KEY, [
    {
      id: "post-1",
      author_id: USER_A,
      author: {
        id: PROFILE_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_A,
        echo_preset: ECHO,
      },
    } as never,
  ]);
  expect(readPersistedHomeFeed(FEED_KEY)?.items?.length).toBe(1);
}

describe("classifyProfileUpdateFeedInvalidation", () => {
  it("thin XP-only / missing profile → thin", () => {
    expect(classifyProfileUpdateFeedInvalidation({ id: PROFILE_A })).toBe(
      "thin",
    );
    expect(classifyProfileUpdateFeedInvalidation(null)).toBe("thin");
  });

  it("explicit identity flag", () => {
    expect(
      classifyProfileUpdateFeedInvalidation({
        id: PROFILE_A,
        feedInvalidation: "identity",
        profile: {
          id: PROFILE_A,
          user_id: USER_A,
          username: "mina",
          display_name: "Mina",
          avatar_url: FACE_A,
        },
      }),
    ).toBe("identity");
  });

  it("explicit structural flag", () => {
    expect(
      classifyProfileUpdateFeedInvalidation({
        id: PROFILE_A,
        feedInvalidation: "structural",
        profile: {
          id: PROFILE_A,
          user_id: USER_A,
          username: "mina",
          display_name: "Mina",
          avatar_url: null,
          is_private: true,
        },
      }),
    ).toBe("structural");
  });

  it("ambiguous parseable profile without flag → structural (safe)", () => {
    expect(
      classifyProfileUpdateFeedInvalidation({
        id: PROFILE_A,
        profile: {
          id: PROFILE_A,
          user_id: USER_A,
          username: "mina",
          display_name: "Mina",
          avatar_url: null,
        },
      }),
    ).toBe("structural");
  });
});

describe("invalidateCachesAfterProfileDisplayUpdate selective Home wipe", () => {
  it("identity-only does not clear Home feed persistence", async () => {
    seedHomePersist();
    const clearFeed = vi.spyOn(dataCache, "clearFeedCache");
    await invalidateCachesAfterProfileDisplayUpdate(USER_A, {
      wipeHomeFeed: false,
    });
    expect(readPersistedHomeFeed(FEED_KEY)?.items?.length).toBe(1);
    expect(clearFeed).not.toHaveBeenCalled();
    clearFeed.mockRestore();
  });

  it("structural wipe clears Home persistence", async () => {
    seedHomePersist();
    const clearFeed = vi.spyOn(dataCache, "clearFeedCache");
    await invalidateCachesAfterProfileDisplayUpdate(USER_A, {
      wipeHomeFeed: true,
    });
    expect(readPersistedHomeFeed(FEED_KEY)).toBeNull();
    expect(clearFeed).toHaveBeenCalled();
    clearFeed.mockRestore();
  });

  it("default remains structural wipe for callers that omit options", async () => {
    seedHomePersist();
    await invalidateCachesAfterProfileDisplayUpdate(USER_A);
    expect(readPersistedHomeFeed(FEED_KEY)).toBeNull();
  });
});

describe("Arch-4B.2 publish path retains Home on identity events", () => {
  it("photo replacement publish sets identity feedInvalidation and keeps Home", async () => {
    seedHomePersist();
    setCachedAvatar(USER_A, FACE_A);

    let detail: unknown = null;
    const onUpdated = (e: Event) => {
      detail = (e as CustomEvent).detail;
    };
    window.addEventListener("profile:updated", onUpdated);
    try {
      const row: ProfileIdentityRow = {
        id: PROFILE_A,
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_A2,
        profile_photos: [FACE_A2],
        echo_preset: ECHO,
        bio: null,
        xp: 0,
        member_no: null,
        instagram_url: null,
        tiktok_url: null,
        telegram_url: null,
        is_private: false,
        social_media_public: false,
        p2p_discover_enabled: true,
      };
      await publishProfileIdentityToCaches(row);
      expect(
        (detail as { feedInvalidation?: string } | null)?.feedInvalidation,
      ).toBe("identity");
      expect(classifyProfileUpdateFeedInvalidation(detail)).toBe("identity");
      expect(getCachedAvatar(USER_A)).toBe(FACE_A2);

      await invalidateCachesAfterProfileDisplayUpdate(USER_A, {
        wipeHomeFeed:
          classifyProfileUpdateFeedInvalidation(detail) === "structural",
      });
      expect(readPersistedHomeFeed(FEED_KEY)?.items?.length).toBe(1);
    } finally {
      window.removeEventListener("profile:updated", onUpdated);
    }
  });

  it("last-photo removal clears face but identity flag retains Home", async () => {
    seedHomePersist();
    setCachedAvatar(USER_A, FACE_A);
    await publishProfileIdentityToCaches({
      id: PROFILE_A,
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: null,
      profile_photos: [],
      echo_preset: null,
      bio: null,
      xp: 0,
      member_no: null,
      instagram_url: null,
      tiktok_url: null,
      telegram_url: null,
      is_private: false,
      social_media_public: false,
      p2p_discover_enabled: true,
    });
    expect(getCachedAvatar(USER_A)).toBeNull();
    await invalidateCachesAfterProfileDisplayUpdate(USER_A, {
      wipeHomeFeed: false,
    });
    expect(readPersistedHomeFeed(FEED_KEY)?.items?.length).toBe(1);
  });

  it("other user's avatar cache remains intact", async () => {
    setCachedAvatar(USER_B, `${USER_B}/avatar/b.webp`);
    await publishProfileIdentityToCaches({
      id: PROFILE_A,
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_A2,
      profile_photos: [FACE_A2],
      echo_preset: null,
      bio: null,
      xp: 0,
      member_no: null,
      instagram_url: null,
      tiktok_url: null,
      telegram_url: null,
    });
    expect(getCachedAvatar(USER_B)).toBe(`${USER_B}/avatar/b.webp`);
  });

  it("author patch preserves engagement on Echo change", () => {
    const patched = patchPostAuthorForProfileUpdate(
      {
        author_id: USER_A,
        like_count: 9,
        is_saved: true,
        is_anonymous: false,
        author: {
          id: PROFILE_A,
          username: "mina",
          display_name: "Mina",
          avatar_url: null,
          echo_preset: ECHO,
        },
      },
      {
        id: PROFILE_A,
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
        echo_preset_included: true,
        echo_preset: "preset:owl_11",
      },
    );
    expect(patched?.like_count).toBe(9);
    expect(patched?.is_saved).toBe(true);
    expect(patched?.author).toMatchObject({ echo_preset: "preset:owl_11" });
  });

  it("identical identity remains a no-op patch", () => {
    expect(
      patchPostAuthorForProfileUpdate(
        {
          author_id: USER_A,
          is_anonymous: false,
          author: {
            id: PROFILE_A,
            username: "mina",
            display_name: "Mina",
            avatar_url: FACE_A,
            echo_preset: ECHO,
          },
        },
        {
          id: PROFILE_A,
          user_id: USER_A,
          username: "mina",
          display_name: "Mina",
          avatar_url: FACE_A,
          echo_preset_included: true,
          echo_preset: ECHO,
        },
      ),
    ).toBeNull();
  });

  it("Phase C eligibility unchanged", () => {
    expect(hasManagedOwnUploadedProfilePhoto([FACE_A], USER_A)).toBe(true);
  });

  it("publish payload still builds complete identity", () => {
    const payload = buildProfileIdentityCachePayload({
      id: PROFILE_A,
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_A,
      profile_photos: [FACE_A],
      echo_preset: ECHO,
      bio: null,
      xp: 0,
      member_no: null,
      instagram_url: null,
      tiktok_url: null,
      telegram_url: null,
    });
    expect(payload.profile_photos).toEqual([FACE_A]);
    expect(payload.echo_preset).toBe(ECHO);
  });

  it("parse still distinguishes omitted vs null Echo", () => {
    expect(
      parseProfileAuthorDisplayPayload({
        id: PROFILE_A,
        profile: {
          id: PROFILE_A,
          user_id: USER_A,
          username: "m",
          display_name: "M",
          avatar_url: null,
          echo_preset: null,
        },
      })?.echo_preset_included,
    ).toBe(true);
    expect(
      parseProfileAuthorDisplayPayload({
        id: PROFILE_A,
        profile: {
          id: PROFILE_A,
          user_id: USER_A,
          username: "m",
          display_name: "M",
          avatar_url: null,
        },
      })?.echo_preset_included,
    ).toBe(false);
  });
});
