/**
 * Arch-2: Discover / Duo / Group / Open Plan identity mappers share
 * resolveProfileIdentityMedia semantics (no Google primary / carousel).
 */
import { describe, expect, it } from "vitest";
import { resolveProfileIdentityMedia } from "./profileIdentityMedia";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import { resolveCachedProfilePhotosKnown } from "./profileCache";
import { avatarDisplayUrl } from "./avatarDisplayUrl";

const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const MANAGED = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/avatar/p1.webp";
const ECHO = "preset:owl_02";

/** Mimic Duo / Discover / Open Plan / Group organizer compact or full payloads. */
function surfaces(payload: {
  profile_photos?: string[];
  avatar_url?: string | null;
  echo_preset?: string | null;
}) {
  return {
    discover: resolveProfileIdentityMedia(payload),
    duo: resolveProfileIdentityMedia(payload),
    groupUp: resolveProfileIdentityMedia({
      // Group browse often ships organizer_avatar_url as avatar_url only
      profile_photos: payload.profile_photos ?? [],
      avatar_url: payload.avatar_url,
      echo_preset: payload.echo_preset,
    }),
    openPlan: resolveProfileIdentityMedia(payload),
  };
}

describe("Arch-2 People surfaces share resolver semantics", () => {
  it("Discover and Duo use consistent resolver semantics", () => {
    const { discover, duo } = surfaces({
      profile_photos: [GOOGLE, MANAGED],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    });
    expect(discover).toEqual(duo);
    expect(discover.primaryPhoto).toBe(MANAGED);
    expect(discover.photos).not.toContain(GOOGLE);
  });

  it("Group Up and Open Plans use consistent resolver semantics", () => {
    const { groupUp, openPlan } = surfaces({
      profile_photos: [GOOGLE],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    });
    expect(groupUp).toEqual(openPlan);
    expect(groupUp.kind).toBe("echo");
    expect(groupUp.primaryPhoto).toBeNull();
  });

  it("unsupported Google photo does not yield a resolvable network primary", () => {
    const googleOnly = resolveProfileIdentityMedia({
      profile_photos: [GOOGLE],
      avatar_url: GOOGLE,
      echo_preset: null,
    });
    expect(googleOnly.primaryPhoto).toBeNull();
    expect(googleOnly.kind).toBe("empty");
    // No primary → PeopleCandidateMedia must not request Google via avatarDisplayUrl(primary)
    expect(avatarDisplayUrl(googleOnly.primaryPhoto)).toBeUndefined();
  });

  it("Echo-only candidate remains presentable", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [],
      avatar_url: null,
      echo_preset: ECHO,
    });
    expect(result.kind).toBe("echo");
    expect(avatarDisplayUrl(result.echoPreset)).toBeTruthy();
  });

  it("no-photo candidate follows empty placeholder kind", () => {
    expect(
      resolveProfileIdentityMedia({
        profile_photos: [],
        avatar_url: null,
        echo_preset: null,
      }).kind,
    ).toBe("empty");
  });

  it("Phase C participation eligibility remains unchanged (Google/Echo non-qualifying)", () => {
    const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    expect(hasManagedOwnUploadedProfilePhoto([GOOGLE], userId)).toBe(false);
    expect(hasManagedOwnUploadedProfilePhoto([ECHO], userId)).toBe(false);
    expect(hasManagedOwnUploadedProfilePhoto([MANAGED], userId)).toBe(true);
  });

  it("profile_photos_known UNKNOWN handling remains correct", () => {
    expect(
      resolveCachedProfilePhotosKnown({
        profile_photos: [],
        profile_photos_known: false,
      }),
    ).toBe(false);
  });

  it("Arch-2B: Discover/Duo/Group/Open Plan agree when rejects lead the array", () => {
    const p1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/avatar/1.webp";
    const p2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/avatar/2.webp";
    const payload = {
      profile_photos: [GOOGLE, GOOGLE, "preset:owl_09", p1, p2],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    };
    const { discover, duo, groupUp, openPlan } = surfaces(payload);
    expect(discover).toEqual(duo);
    expect(duo).toEqual(groupUp);
    expect(groupUp).toEqual(openPlan);
    expect(discover.photos).toEqual([p1, p2]);
    expect(discover.primaryPhoto).toBe(p1);
    expect(discover.photos).not.toContain(GOOGLE);
    expect(avatarDisplayUrl(discover.primaryPhoto)).toBeTruthy();
  });
});
