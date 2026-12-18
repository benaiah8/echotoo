/**
 * @vitest-environment jsdom
 * Arch-4B.1: authoritative identity publication + avatar_cache replace/clear.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "./avatarCache";
import {
  inspectCachedProfile,
  setCachedProfile,
} from "./profileCache";
import {
  buildProfileIdentityCachePayload,
  publishProfileIdentityToCaches,
  syncAuthoritativeIdentityFace,
  type ProfileIdentityRow,
} from "./publishProfileIdentityRow";
import {
  parseProfileAuthorDisplayPayload,
  patchPostAuthorForProfileUpdate,
} from "./profileAuthorSync";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
} from "./sessionOwnership";
import { publishVerifiedViewerFace } from "./viewerAvatarPresentation";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROFILE_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const FACE_A = `${USER_A}/avatar/face-a.webp`;
const FACE_A2 = `${USER_A}/avatar/face-a2.webp`;
const FACE_B = `${USER_B}/avatar/face-b.webp`;
const ECHO = "preset:owl_04";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";

function row(
  partial: Partial<ProfileIdentityRow> &
    Pick<ProfileIdentityRow, "id" | "user_id">,
): ProfileIdentityRow {
  return {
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
    ...partial,
  };
}

beforeEach(() => {
  localStorage.clear();
  clearCachedAvatar(USER_A);
  clearCachedAvatar(USER_B);
  __resetSessionOwnershipForTests();
  applyBootstrapSession(USER_A);
});

describe("Arch-4B.1 authoritative face sync", () => {
  it("new uploaded primary photo replaces cached face", () => {
    setCachedAvatar(USER_A, FACE_A);
    syncAuthoritativeIdentityFace({
      userId: USER_A,
      profile_photos: [FACE_A2],
      avatar_url: FACE_A2,
      echo_preset: ECHO,
    });
    expect(getCachedAvatar(USER_A)).toBe(FACE_A2);
  });

  it("photo replacement is scoped to the correct user", () => {
    setCachedAvatar(USER_A, FACE_A);
    setCachedAvatar(USER_B, FACE_B);
    syncAuthoritativeIdentityFace({
      userId: USER_A,
      profile_photos: [FACE_A2],
      avatar_url: FACE_A2,
    });
    expect(getCachedAvatar(USER_A)).toBe(FACE_A2);
    expect(getCachedAvatar(USER_B)).toBe(FACE_B);
  });

  it("last photo removed with Echo → cache becomes Echo", () => {
    setCachedAvatar(USER_A, FACE_A);
    syncAuthoritativeIdentityFace({
      userId: USER_A,
      profile_photos: [],
      avatar_url: ECHO,
      echo_preset: ECHO,
    });
    expect(getCachedAvatar(USER_A)).toBe(ECHO);
  });

  it("last photo removed without Echo → per-user cache cleared", () => {
    setCachedAvatar(USER_A, FACE_A);
    syncAuthoritativeIdentityFace({
      userId: USER_A,
      profile_photos: [],
      avatar_url: null,
      echo_preset: null,
    });
    expect(getCachedAvatar(USER_A)).toBeNull();
  });

  it("invalid Google URL does not clear a cached face (rejected write)", () => {
    setCachedAvatar(USER_A, FACE_A);
    // Admission rejects Google — setCachedAvatar no-op; publishVerified only
    // clears when resolved face is empty. Passing Google as "face" via helper
    // resolves to empty only when photos/echo empty — that IS authoritative clear.
    // Rejected write path: setCachedAvatar(GOOGLE) must not clear FACE_A.
    setCachedAvatar(USER_A, GOOGLE);
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("identical identity publish avoids unnecessary cache token change", () => {
    setCachedAvatar(USER_A, FACE_A);
    syncAuthoritativeIdentityFace({
      userId: USER_A,
      profile_photos: [FACE_A],
      avatar_url: FACE_A,
      echo_preset: ECHO,
    });
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
    syncAuthoritativeIdentityFace({
      userId: USER_A,
      profile_photos: [FACE_A],
      avatar_url: FACE_A,
      echo_preset: ECHO,
    });
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });

  it("publishProfileIdentityToCaches clears before profile:updated", async () => {
    setCachedAvatar(USER_A, FACE_A);
    const order: string[] = [];
    const onUpdated = () => {
      order.push(`event:${getCachedAvatar(USER_A) ?? "null"}`);
    };
    window.addEventListener("profile:updated", onUpdated);
    try {
      await publishProfileIdentityToCaches(
        row({
          id: PROFILE_A,
          user_id: USER_A,
          profile_photos: [],
          avatar_url: null,
          echo_preset: null,
        }),
      );
      expect(order[0]).toBe("event:null");
      expect(getCachedAvatar(USER_A)).toBeNull();
    } finally {
      window.removeEventListener("profile:updated", onUpdated);
    }
  });

  it("authoritative [] marks profile_photos_known true", () => {
    const payload = buildProfileIdentityCachePayload(
      row({
        id: PROFILE_A,
        user_id: USER_A,
        profile_photos: [],
        echo_preset: null,
      }),
    );
    setCachedProfile(payload as Parameters<typeof setCachedProfile>[0]);
    expect(inspectCachedProfile(PROFILE_A)?.profilePhotosKnown).toBe(true);
    expect(inspectCachedProfile(PROFILE_A)?.data.profile_photos).toEqual([]);
  });

  it("omitted profile_photos on setCachedProfile does not become known empty", () => {
    setCachedProfile({
      id: PROFILE_A,
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_A,
      profile_photos: [FACE_A],
      echo_preset: ECHO,
      bio: null,
      xp: 0,
    } as Parameters<typeof setCachedProfile>[0]);
    setCachedProfile({
      id: PROFILE_A,
      user_id: USER_A,
      username: "mina2",
      display_name: "Mina",
      avatar_url: FACE_A,
      bio: "hi",
      xp: 1,
    } as Parameters<typeof setCachedProfile>[0]);
    const hit = inspectCachedProfile(PROFILE_A);
    expect(hit?.data.profile_photos).toEqual([FACE_A]);
    expect(hit?.profilePhotosKnown).toBe(true);
  });

  it("Phase C eligibility unchanged", () => {
    expect(hasManagedOwnUploadedProfilePhoto([GOOGLE], USER_A)).toBe(false);
    expect(hasManagedOwnUploadedProfilePhoto([FACE_A], USER_A)).toBe(true);
  });

  it("A → B → A ownership: clear B does not clear A", () => {
    setCachedAvatar(USER_A, FACE_A);
    setCachedAvatar(USER_B, FACE_B);
    publishVerifiedViewerFace({
      userId: USER_B,
      face: null,
      echoOrPresetFace: null,
    });
    expect(getCachedAvatar(USER_B)).toBeNull();
    expect(getCachedAvatar(USER_A)).toBe(FACE_A);
  });
});

describe("Arch-4B.1 author Echo patch", () => {
  it("omitted echo preserves existing author Echo", () => {
    const patched = patchPostAuthorForProfileUpdate(
      {
        author_id: USER_A,
        like_count: 3,
        is_anonymous: false,
        author: {
          id: PROFILE_A,
          username: "old",
          display_name: "Old",
          avatar_url: GOOGLE,
          echo_preset: ECHO,
        },
      },
      {
        id: PROFILE_A,
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
        echo_preset_included: false,
      },
    );
    expect(patched?.author).toMatchObject({
      username: "mina",
      echo_preset: ECHO,
    });
    expect(patched?.like_count).toBe(3);
  });

  it("explicit Echo change patches author Echo", () => {
    const next = "preset:owl_09";
    const patched = patchPostAuthorForProfileUpdate(
      {
        author_id: USER_A,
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
        echo_preset: next,
      },
    );
    expect(patched?.author).toMatchObject({ echo_preset: next });
  });

  it("explicit echo null is distinguishable from omitted", () => {
    const detail = {
      id: PROFILE_A,
      profile: {
        id: PROFILE_A,
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
        echo_preset: null,
      },
    };
    const parsed = parseProfileAuthorDisplayPayload(detail);
    expect(parsed?.echo_preset_included).toBe(true);
    expect(parsed?.echo_preset).toBeNull();

    const omitted = parseProfileAuthorDisplayPayload({
      id: PROFILE_A,
      profile: {
        id: PROFILE_A,
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
      },
    });
    expect(omitted?.echo_preset_included).toBe(false);

    const cleared = patchPostAuthorForProfileUpdate(
      {
        author_id: USER_A,
        is_anonymous: false,
        author: {
          id: PROFILE_A,
          username: "mina",
          display_name: "Mina",
          avatar_url: null,
          echo_preset: ECHO,
        },
      },
      parsed!,
    );
    expect(cleared?.author).toMatchObject({ echo_preset: null });
  });

  it("identical identity returns null (no remount rewrite)", () => {
    const item = {
      author_id: USER_A,
      is_anonymous: false,
      author: {
        id: PROFILE_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_A,
        echo_preset: ECHO,
      },
    };
    expect(
      patchPostAuthorForProfileUpdate(item, {
        id: PROFILE_A,
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_A,
        echo_preset_included: true,
        echo_preset: ECHO,
      }),
    ).toBeNull();
  });
});
