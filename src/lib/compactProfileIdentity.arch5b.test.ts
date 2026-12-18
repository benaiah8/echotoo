/**
 * @vitest-environment jsdom
 * Arch-5B — remaining compact identity mappers (blocks, follow requests, RSVP fallback).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { mapBlockedUserListRow } from "../api/services/blocks";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "./avatarCache";
import { resolvePrimaryProfileFaceUrl } from "./avatarDisplayUrl";
import { mapIncomingFollowIdentity } from "./incomingFollowRequests";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import {
  LEGACY_VIEWER_AVATAR_URL_KEY,
  readViewerScopedCachedAvatar,
} from "./viewerAvatarPresentation";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FACE = `${USER_A}/avatar/face.webp`;
const FACE_2 = `${USER_A}/avatar/face-2.webp`;
const ECHO = "preset:owl_04";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const LEGACY = "https://cdn.example.com/legacy.jpg";

beforeEach(() => {
  localStorage.clear();
  clearCachedAvatar(USER_A);
  clearCachedAvatar(USER_B);
});

describe("Arch-5B shared face precedence", () => {
  it("1–6. managed / legacy / Google / Echo / empty", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: FACE,
        echo_preset: ECHO,
        profile_photos: null,
      }),
    ).toBe(FACE);

    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: LEGACY,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBe(LEGACY);

    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBeUndefined();

    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: ECHO,
        profile_photos: null,
      }),
    ).toBe(ECHO);

    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: null,
        echo_preset: ECHO,
        profile_photos: null,
      }),
    ).toBe(ECHO);

    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: null,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBeUndefined();
  });
});

describe("Arch-5B blocked-user mapper", () => {
  it("7–8 + 14. preserves userId + Echo", () => {
    const row = mapBlockedUserListRow({
      blockId: "b1",
      blockedUserId: USER_A,
      blockedAt: "2024-01-01T00:00:00.000Z",
      profile: {
        id: "prof-a",
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE,
        echo_preset: ECHO,
      },
    });
    expect(row.blockedUserId).toBe(USER_A);
    expect(row.avatar_url).toBe(FACE);
    expect(row.echo_preset).toBe(ECHO);
  });

  it("15–17. removal / incomplete / no re-prime", () => {
    setCachedAvatar(USER_A, FACE);
    clearCachedAvatar(USER_A);
    const removed = mapBlockedUserListRow({
      blockId: "b1",
      blockedUserId: USER_A,
      blockedAt: "2024-01-01T00:00:00.000Z",
      profile: {
        id: "prof-a",
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
        echo_preset: ECHO,
      },
    });
    expect(removed.avatar_url).toBeNull();
    expect(removed.echo_preset).toBe(ECHO);
    expect(getCachedAvatar(USER_A)).toBeNull();

    const thin = mapBlockedUserListRow({
      blockId: "b1",
      blockedUserId: USER_A,
      blockedAt: "2024-01-01T00:00:00.000Z",
      profile: {
        id: "prof-a",
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_2,
      },
    });
    expect(thin).not.toHaveProperty("echo_preset");
    expect(thin.avatar_url).toBe(FACE_2);
  });
});

describe("Arch-5B incoming follow identity", () => {
  it("13. follow request Echo + subject userId", () => {
    const row = mapIncomingFollowIdentity({
      followerId: "prof-a",
      followingId: "prof-viewer",
      createdAt: "2024-01-01T00:00:00.000Z",
      profile: {
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
        echo_preset: ECHO,
      },
    });
    expect(row.userId).toBe(USER_A);
    expect(row.echoPreset).toBe(ECHO);
    expect(row.avatarUrl).toBeNull();
  });

  it("17. incomplete profile preserves previous Echo", () => {
    const previous = mapIncomingFollowIdentity({
      followerId: "prof-a",
      followingId: "prof-viewer",
      createdAt: "2024-01-01T00:00:00.000Z",
      profile: {
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE,
        echo_preset: ECHO,
      },
    });
    const next = mapIncomingFollowIdentity({
      followerId: "prof-a",
      followingId: "prof-viewer",
      createdAt: "2024-01-01T00:00:00.000Z",
      profile: {
        user_id: USER_A,
        username: "mina",
        display_name: "Mina Two",
        avatar_url: FACE,
      },
      previous,
    });
    expect(next.displayName).toBe("Mina Two");
    expect(next.echoPreset).toBe(ECHO);
  });
});

describe("Arch-5B RSVP compact hydrate shape", () => {
  it("12. getProfilesByUserIds-shaped RSVP map keeps Echo", () => {
    const profilesData = [
      {
        id: "prof-a",
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: null as string | null,
        echo_preset: ECHO,
      },
    ];
    const userProfiles = profilesData.map((p) => ({
      id: p.id,
      user_id: p.user_id,
      username: p.username,
      display_name: p.display_name,
      avatar_url: p.avatar_url,
      echo_preset: p.echo_preset ?? null,
    }));
    const users = [{ user_id: USER_A, status: "going" as const }].map(
      (item) => {
        const profile = userProfiles.find((p) => p.user_id === item.user_id);
        return {
          id: profile?.id || item.user_id,
          username: profile?.username || null,
          display_name: profile?.display_name || null,
          avatar_url: profile?.avatar_url || null,
          echo_preset: profile?.echo_preset ?? null,
          status: item.status,
        };
      },
    );
    expect(users[0].echo_preset).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: users[0].avatar_url,
        echo_preset: users[0].echo_preset,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });
});

describe("Arch-5B viewer seed + isolation", () => {
  it("18. never seeds from unscoped my_avatar_url", () => {
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE);
    expect(readViewerScopedCachedAvatar(USER_A)).toBeNull();
    setCachedAvatar(USER_A, FACE_2);
    expect(readViewerScopedCachedAvatar(USER_A)).toBe(FACE_2);
    expect(readViewerScopedCachedAvatar(USER_B)).toBeNull();
  });

  it("19–20. mapping equality / business keys unchanged", () => {
    const a = mapBlockedUserListRow({
      blockId: "b1",
      blockedUserId: USER_A,
      blockedAt: "2024-01-01T00:00:00.000Z",
      profile: {
        id: "prof-a",
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE,
        echo_preset: ECHO,
      },
    });
    const b = mapBlockedUserListRow({
      blockId: "b1",
      blockedUserId: USER_A,
      blockedAt: "2024-01-01T00:00:00.000Z",
      profile: {
        id: "prof-a",
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE,
        echo_preset: ECHO,
      },
    });
    expect(a).toEqual(b);
    expect(a.blockId).toBe("b1");
    expect(a.blockedUserId).toBe(USER_A);
  });

  it("21. Phase C eligibility unchanged", () => {
    expect(hasManagedOwnUploadedProfilePhoto([FACE], USER_A)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([], USER_A)).toBe(false);
  });
});
