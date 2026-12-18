import { describe, expect, it } from "vitest";
import {
  buildCanonicalOwnAvatarObjectPath,
  hasManagedOwnUploadedProfilePhoto,
  isCanonicalOwnAvatarObjectPath,
  listManagedOwnUploadedProfilePhotos,
  PROFILE_PHOTO_REQUIRED_ERROR_CONTRACT,
  viewerHasQualifyingUploadedProfilePhoto,
} from "./profilePhotoParticipationEligibility";

const UID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const OTHER = "11111111-1111-4111-8111-111111111111";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocExampleAvatarToken=s96-c";
const ECHO = "preset:owl_07";
const HTTPS = "https://cdn.example.com/face.webp";
const OWN_FILE = "5faee609-aeb3-4e0c-884f-81e83462c010.webp";
const OWN = buildCanonicalOwnAvatarObjectPath(UID, OWN_FILE);
const OWN_B = buildCanonicalOwnAvatarObjectPath(
  UID,
  "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp",
);
const OWN_C = buildCanonicalOwnAvatarObjectPath(
  UID,
  "cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp",
);
const OTHER_MANAGED = buildCanonicalOwnAvatarObjectPath(
  OTHER,
  "dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp",
);
const FAKE_OWN = buildCanonicalOwnAvatarObjectPath(UID, "missing-object.webp");

function decide(photos: (string | null | undefined)[], existing: string[]) {
  return viewerHasQualifyingUploadedProfilePhoto({
    userId: UID,
    profilePhotos: photos,
    existingMediaObjectNames: existing,
  });
}

describe("listManagedOwnUploadedProfilePhotos (soft client)", () => {
  it("keeps only own managed keys; drops Google/Echo/HTTPS/cross-user", () => {
    expect(
      listManagedOwnUploadedProfilePhotos(
        [GOOGLE, ECHO, HTTPS, OTHER_MANAGED, OWN, OWN_B],
        UID,
      ),
    ).toEqual([OWN, OWN_B]);
    expect(hasManagedOwnUploadedProfilePhoto([HTTPS], UID)).toBe(false);
    expect(hasManagedOwnUploadedProfilePhoto([OWN], UID)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([FAKE_OWN], UID)).toBe(true);
  });
});

describe("isCanonicalOwnAvatarObjectPath", () => {
  it("accepts a single-segment own avatar key", () => {
    expect(isCanonicalOwnAvatarObjectPath(UID, OWN)).toBe(true);
  });

  it("rejects empty, Google, Echo, HTTPS, other-user, traversal, nested", () => {
    expect(isCanonicalOwnAvatarObjectPath(UID, null)).toBe(false);
    expect(isCanonicalOwnAvatarObjectPath(UID, "")).toBe(false);
    expect(isCanonicalOwnAvatarObjectPath(UID, GOOGLE)).toBe(false);
    expect(isCanonicalOwnAvatarObjectPath(UID, ECHO)).toBe(false);
    expect(isCanonicalOwnAvatarObjectPath(UID, HTTPS)).toBe(false);
    expect(isCanonicalOwnAvatarObjectPath(UID, OTHER_MANAGED)).toBe(false);
    expect(
      isCanonicalOwnAvatarObjectPath(UID, `${UID}/avatar/../secret.webp`),
    ).toBe(false);
    expect(
      isCanonicalOwnAvatarObjectPath(UID, `${UID}/avatar/nested/file.webp`),
    ).toBe(false);
    expect(
      isCanonicalOwnAvatarObjectPath(UID, `${UID}/avatar/file.webp?x=1`),
    ).toBe(false);
    expect(isCanonicalOwnAvatarObjectPath(UID, `/${UID}/avatar/${OWN_FILE}`)).toBe(
      false,
    );
  });
});

describe("viewerHasQualifyingUploadedProfilePhoto (pure mirror)", () => {
  it("1. no profile photo", () => {
    expect(decide(null as unknown as string[], [OWN])).toBe(false);
    expect(decide(undefined as unknown as string[], [OWN])).toBe(false);
  });

  it("2. empty photo array", () => {
    expect(decide([], [OWN])).toBe(false);
  });

  it("3. Google OAuth photo only", () => {
    expect(decide([GOOGLE], [OWN])).toBe(false);
  });

  it("4. Echo preset only", () => {
    expect(decide([ECHO], [OWN])).toBe(false);
  });

  it("5. arbitrary HTTPS photo", () => {
    expect(decide([HTTPS], [OWN])).toBe(false);
  });

  it("6. fake own managed path with no object", () => {
    expect(decide([FAKE_OWN], [OWN])).toBe(false);
    expect(decide([FAKE_OWN], [])).toBe(false);
  });

  it("7. another user's real managed path", () => {
    expect(decide([OTHER_MANAGED], [OTHER_MANAGED, OWN])).toBe(false);
  });

  it("8. one valid own uploaded object", () => {
    expect(decide([OWN], [OWN])).toBe(true);
  });

  it("9. mixed Google + valid own upload", () => {
    expect(decide([GOOGLE, OWN], [OWN])).toBe(true);
  });

  it("10. two or three valid uploads", () => {
    expect(decide([OWN, OWN_B], [OWN, OWN_B])).toBe(true);
    expect(decide([OWN, OWN_B, OWN_C], [OWN, OWN_B, OWN_C])).toBe(true);
  });

  it("11. malformed or traversal-based paths", () => {
    expect(decide([`${UID}/avatar/../x.webp`], [`${UID}/avatar/../x.webp`])).toBe(
      false,
    );
    expect(
      decide([`${UID}/avatar/a/b.webp`], [`${UID}/avatar/a/b.webp`]),
    ).toBe(false);
    expect(decide(["media/" + OWN], [OWN])).toBe(false);
  });

  it("12. deleted/missing object", () => {
    expect(decide([OWN], [])).toBe(false);
  });

  it("one qualifying entry is enough among invalid siblings", () => {
    expect(decide([GOOGLE, ECHO, HTTPS, OWN, OTHER_MANAGED], [OWN])).toBe(true);
  });

  it("missing user id never qualifies", () => {
    expect(
      viewerHasQualifyingUploadedProfilePhoto({
        userId: null,
        profilePhotos: [OWN],
        existingMediaObjectNames: [OWN],
      }),
    ).toBe(false);
  });
});

describe("profile_photo_required error contract", () => {
  it("15. MESSAGE/DETAIL/HINT and P0001 match frontend classifier id", () => {
    expect(PROFILE_PHOTO_REQUIRED_ERROR_CONTRACT.message).toBe(
      "profile_photo_required",
    );
    expect(PROFILE_PHOTO_REQUIRED_ERROR_CONTRACT.detail).toBe(
      "profile_photo_required",
    );
    expect(PROFILE_PHOTO_REQUIRED_ERROR_CONTRACT.hint).toBe(
      "profile_photo_required",
    );
    expect(PROFILE_PHOTO_REQUIRED_ERROR_CONTRACT.errcode).toBe("P0001");
  });
});
