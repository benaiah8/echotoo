/**
 * @vitest-environment jsdom
 * Arch-5C — remaining viewer avatar identity consolidation.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "./avatarCache";
import { resolvePrimaryProfileFaceUrl } from "./avatarDisplayUrl";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
  getSessionGeneration,
} from "./sessionOwnership";
import {
  LEGACY_VIEWER_AVATAR_URL_KEY,
  LEGACY_VIEWER_DISPLAY_NAME_KEY,
  clearLegacyViewerPresentationKeys,
  publishVerifiedViewerFace,
  readViewerScopedCachedAvatar,
  readViewerScopedFaceToken,
  splitViewerFaceToken,
} from "./viewerAvatarPresentation";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const FACE_A = `${USER_A}/avatar/face.webp`;
const FACE_A2 = `${USER_A}/avatar/face-2.webp`;
const FACE_B = `${USER_B}/avatar/face.webp`;
const ECHO = "preset:owl_04";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";

/** Mirrors Invite / GroupUp / CreateChooser / MatchDeck seed after Arch-5C. */
function seedViewerCompactIdentity(userId: string | null) {
  const face = splitViewerFaceToken(readViewerScopedFaceToken(userId));
  return {
    userId,
    avatarUrl: face.url,
    echoPreset: face.echoPreset,
    displayName:
      typeof localStorage !== "undefined"
        ? localStorage.getItem(LEGACY_VIEWER_DISPLAY_NAME_KEY)
        : null,
  };
}

beforeEach(() => {
  localStorage.clear();
  clearCachedAvatar(USER_A);
  clearCachedAvatar(USER_B);
  __resetSessionOwnershipForTests();
});

describe("Arch-5C readViewerScopedFaceToken / split", () => {
  it("1. uploaded photo viewer", () => {
    setCachedAvatar(USER_A, FACE_A);
    expect(readViewerScopedFaceToken(USER_A)).toBe(FACE_A);
    expect(splitViewerFaceToken(FACE_A)).toEqual({
      url: FACE_A,
      echoPreset: null,
    });
    expect(seedViewerCompactIdentity(USER_A).avatarUrl).toBe(FACE_A);
  });

  it("2. Echo-only viewer", () => {
    setCachedAvatar(USER_A, ECHO);
    expect(readViewerScopedCachedAvatar(USER_A)).toBeNull();
    expect(readViewerScopedFaceToken(USER_A)).toBe(ECHO);
    expect(splitViewerFaceToken(ECHO)).toEqual({
      url: null,
      echoPreset: ECHO,
    });
    expect(seedViewerCompactIdentity(USER_A).echoPreset).toBe(ECHO);
  });

  it("3. Google-only does not become a scoped face token", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBeUndefined();
    setCachedAvatar(USER_A, GOOGLE);
    expect(readViewerScopedFaceToken(USER_A)).toBeNull();
  });

  it("4. empty identity", () => {
    expect(readViewerScopedFaceToken(USER_A)).toBeNull();
    expect(seedViewerCompactIdentity(USER_A)).toMatchObject({
      avatarUrl: null,
      echoPreset: null,
    });
  });

  it("5. photo replacement", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A });
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A2 });
    expect(readViewerScopedFaceToken(USER_A)).toBe(FACE_A2);
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBe(FACE_A2);
  });

  it("6. last-photo removal clears scoped + legacy mirror", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({ userId: USER_A, face: FACE_A });
    publishVerifiedViewerFace({
      userId: USER_A,
      face: null,
      echoOrPresetFace: null,
    });
    expect(getCachedAvatar(USER_A)).toBeNull();
    expect(readViewerScopedFaceToken(USER_A)).toBeNull();
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBeNull();
  });

  it("7. existing cached alternate for another user stays isolated", () => {
    setCachedAvatar(USER_A, FACE_A);
    setCachedAvatar(USER_B, FACE_B);
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    expect(seedViewerCompactIdentity(USER_B).avatarUrl).toBe(FACE_B);
    expect(seedViewerCompactIdentity(USER_A).avatarUrl).toBe(FACE_A);
  });

  it("8. A → B → A generation / legacy poison", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({
      userId: USER_A,
      face: FACE_A,
      displayName: "A",
    });
    const genA = getSessionGeneration();
    expect(genA).toBeGreaterThan(0);

    applySessionAuthEvent("SIGNED_OUT", null);
    clearLegacyViewerPresentationKeys();
    applySessionAuthEvent("SIGNED_IN", USER_B);
    expect(seedViewerCompactIdentity(USER_B).avatarUrl).toBeNull();
    expect(localStorage.getItem(LEGACY_VIEWER_AVATAR_URL_KEY)).toBeNull();

    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    expect(seedViewerCompactIdentity(USER_B).avatarUrl).toBeNull();

    applySessionAuthEvent("SIGNED_OUT", null);
    clearLegacyViewerPresentationKeys();
    applySessionAuthEvent("SIGNED_IN", USER_A);
    expect(seedViewerCompactIdentity(USER_A).avatarUrl).toBe(FACE_A);
  });

  it("9. incomplete hydration: legacy URL alone never seeds", () => {
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    expect(seedViewerCompactIdentity(USER_A).avatarUrl).toBeNull();
    expect(seedViewerCompactIdentity(null).avatarUrl).toBeNull();
  });
});

describe("Arch-5C consumer seed contracts", () => {
  it("10. Invite current-viewer identity", () => {
    setCachedAvatar(USER_A, ECHO);
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_B);
    const inviteYou = seedViewerCompactIdentity(USER_A);
    expect(inviteYou.echoPreset).toBe(ECHO);
    expect(inviteYou.avatarUrl).toBeNull();
  });

  it("11. Group Up request current-viewer identity", () => {
    setCachedAvatar(USER_A, FACE_A);
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_B);
    const self = seedViewerCompactIdentity(USER_A);
    expect(self.avatarUrl).toBe(FACE_A);
    expect(self.avatarUrl).not.toBe(FACE_B);
  });

  it("12. Create chooser identity", () => {
    setCachedAvatar(USER_A, ECHO);
    localStorage.setItem("my_display_name", "Mina");
    const me = seedViewerCompactIdentity(USER_A);
    expect(me.echoPreset).toBe(ECHO);
    expect(me.displayName).toBe("Mina");
  });

  it("13. MatchDeck current-viewer preview", () => {
    applyBootstrapSession(USER_A);
    publishVerifiedViewerFace({
      userId: USER_A,
      face: null,
      echoOrPresetFace: ECHO,
      displayName: "Mina",
    });
    const viewer = seedViewerCompactIdentity(USER_A);
    expect(viewer.echoPreset).toBe(ECHO);
    expect(viewer.displayName).toBe("Mina");
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: viewer.avatarUrl,
        echo_preset: viewer.echoPreset,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });

  it("14. no cross-user cache contamination via legacy mirror", () => {
    applyBootstrapSession(USER_B);
    localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, FACE_A);
    setCachedAvatar(USER_A, FACE_A);
    expect(readViewerScopedFaceToken(USER_B)).toBeNull();
    expect(seedViewerCompactIdentity(USER_B).avatarUrl).toBeNull();
  });

  it("15. Phase C eligibility unchanged by presentation helpers", () => {
    expect(hasManagedOwnUploadedProfilePhoto([FACE_A], USER_A)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([], USER_A)).toBe(false);
    expect(hasManagedOwnUploadedProfilePhoto([ECHO], USER_A)).toBe(false);
  });

  it("16. Google + Echo fallback still resolves Echo", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        echo_preset: ECHO,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });
});

describe("Arch-5C source consumers drop unsafe my_avatar_url reads", () => {
  it("named consumers no longer getItem my_avatar_url", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const files = [
      "src/components/notifications/InviteNotificationItem.tsx",
      "src/components/messages/GroupUpRequestGroupCard.tsx",
      "src/components/create/CreateChooserPanel.tsx",
      "src/hooks/usePeopleMatchDeckPreview.ts",
      "src/pages/CreateFinalizePage.tsx",
      "src/pages/PreviewPage.tsx",
    ];
    for (const rel of files) {
      const src = readFileSync(join(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/getItem\(\s*["']my_avatar_url["']\s*\)/);
      expect(src).toContain("readViewerScopedFaceToken");
    }
  });
});
