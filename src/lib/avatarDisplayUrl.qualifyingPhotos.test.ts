import { describe, expect, it } from "vitest";
import {
  hasQualifyingUploadedProfilePhoto,
  listQualifyingUploadedProfilePhotos,
  normalizeQualifyingProfilePhotosForWrite,
  primaryQualifyingUploadedProfilePhoto,
  resolveCircleAvatarSource,
  resolvePrimaryProfileFaceUrl,
} from "./avatarDisplayUrl";
import { normalizeProfilePhotos, PROFILE_PHOTOS_MAX } from "./profilePhotos";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";

const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const ECHO = "preset:owl_07";
const UPLOADED = "https://cdn.example.com/face.webp";
const MANAGED = "11111111-1111-4111-8111-111111111111/avatar/uuid.webp";
const MANAGED_B = "11111111-1111-4111-8111-111111111111/avatar/uuid-b.webp";

describe("qualifying uploaded profile photos", () => {
  it("rejects empty, Google-only, and Echo-only arrays", () => {
    expect(listQualifyingUploadedProfilePhotos([])).toEqual([]);
    expect(listQualifyingUploadedProfilePhotos([GOOGLE])).toEqual([]);
    expect(listQualifyingUploadedProfilePhotos([ECHO])).toEqual([]);
    expect(hasQualifyingUploadedProfilePhoto([GOOGLE, ECHO])).toBe(false);
  });

  it("keeps managed uploads and supported external https photos", () => {
    expect(listQualifyingUploadedProfilePhotos([MANAGED])).toEqual([MANAGED]);
    expect(listQualifyingUploadedProfilePhotos([UPLOADED])).toEqual([UPLOADED]);
    expect(hasQualifyingUploadedProfilePhoto([UPLOADED])).toBe(true);
  });

  it("keeps the upload when Google is also present", () => {
    expect(listQualifyingUploadedProfilePhotos([GOOGLE, UPLOADED])).toEqual([
      UPLOADED,
    ]);
    expect(hasQualifyingUploadedProfilePhoto([GOOGLE, UPLOADED])).toBe(true);
  });

  it("drops Google after the last qualifying upload is removed", () => {
    expect(listQualifyingUploadedProfilePhotos([GOOGLE, UPLOADED])).toEqual([
      UPLOADED,
    ]);
    expect(listQualifyingUploadedProfilePhotos([GOOGLE])).toEqual([]);
  });

  it("Arch-2B: three supported photos remain three", () => {
    expect(
      listQualifyingUploadedProfilePhotos([MANAGED, MANAGED_B, UPLOADED]),
    ).toEqual([MANAGED, MANAGED_B, UPLOADED]);
  });

  it("Arch-2B: rejected leading URLs do not hide later supported photos", () => {
    expect(
      listQualifyingUploadedProfilePhotos([
        GOOGLE,
        ECHO,
        GOOGLE,
        MANAGED,
        MANAGED_B,
        UPLOADED,
      ]),
    ).toEqual([MANAGED, MANAGED_B, UPLOADED]);
  });

  it("Arch-2B: rejected middle URLs do not hide later supported photos", () => {
    expect(
      listQualifyingUploadedProfilePhotos([
        MANAGED,
        GOOGLE,
        ECHO,
        MANAGED_B,
        UPLOADED,
      ]),
    ).toEqual([MANAGED, MANAGED_B, UPLOADED]);
  });

  it("Arch-2B: mixed managed and supported legacy preserve relative order", () => {
    expect(
      listQualifyingUploadedProfilePhotos([UPLOADED, GOOGLE, MANAGED]),
    ).toEqual([UPLOADED, MANAGED]);
  });

  it("Arch-2B: duplicates and malformed follow filter-then-cap semantics", () => {
    expect(
      listQualifyingUploadedProfilePhotos([
        MANAGED,
        MANAGED,
        "",
        null,
        undefined,
        "   ",
        MANAGED_B,
        UPLOADED,
      ] as (string | null | undefined)[]),
    ).toEqual([MANAGED, MANAGED_B, UPLOADED]);
  });

  it("Arch-2B: caps presentation at three after filtering", () => {
    const fourth = "22222222-2222-4222-8222-222222222222/avatar/extra.webp";
    expect(
      listQualifyingUploadedProfilePhotos([
        GOOGLE,
        MANAGED,
        MANAGED_B,
        UPLOADED,
        fourth,
      ]),
    ).toEqual([MANAGED, MANAGED_B, UPLOADED]);
  });

  it("Arch-2B: storage normalize still caps raw entries at three (editor limit)", () => {
    const fourth = "22222222-2222-4222-8222-222222222222/avatar/extra.webp";
    const raw = [GOOGLE, GOOGLE, GOOGLE, MANAGED, MANAGED_B, UPLOADED, fourth];
    expect(normalizeProfilePhotos(raw)).toHaveLength(PROFILE_PHOTOS_MAX);
    expect(normalizeProfilePhotos(raw)).toEqual([GOOGLE, GOOGLE, GOOGLE]);
    // Presentation selection still recovers the managed faces.
    expect(listQualifyingUploadedProfilePhotos(raw)).toEqual([
      MANAGED,
      MANAGED_B,
      UPLOADED,
    ]);
  });

  it("Arch-2B: Phase C managed-own eligibility unchanged (Google never qualifies)", () => {
    const owner = "11111111-1111-4111-8111-111111111111";
    expect(hasManagedOwnUploadedProfilePhoto([GOOGLE, UPLOADED], owner)).toBe(
      false,
    );
    expect(
      hasManagedOwnUploadedProfilePhoto([GOOGLE, GOOGLE, GOOGLE, MANAGED], owner),
    ).toBe(true);
  });
});

describe("primary profile face selection", () => {
  it("1. Google-only → Echo fallback", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        profile_photos: [GOOGLE],
        echo_preset: ECHO,
      }),
    ).toBe(ECHO);
    expect(
      resolveCircleAvatarSource({
        url: GOOGLE,
        echoPreset: ECHO,
        profilePhotos: [GOOGLE],
      }),
    ).toBe(ECHO);
  });

  it("2. Google + qualifying upload → uploaded photo is primary", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        profile_photos: [GOOGLE, MANAGED],
        echo_preset: ECHO,
      }),
    ).toBe(MANAGED);
    expect(primaryQualifyingUploadedProfilePhoto([GOOGLE, MANAGED])).toBe(
      MANAGED,
    );
  });

  it("3. Two qualifying photos → first is primary", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: MANAGED_B,
        profile_photos: [MANAGED, MANAGED_B],
        echo_preset: ECHO,
      }),
    ).toBe(MANAGED);
  });

  it("4. Reordering photos → new first photo is primary", () => {
    expect(
      primaryQualifyingUploadedProfilePhoto([MANAGED, MANAGED_B]),
    ).toBe(MANAGED);
    expect(
      primaryQualifyingUploadedProfilePhoto([MANAGED_B, MANAGED]),
    ).toBe(MANAGED_B);
    expect(
      resolvePrimaryProfileFaceUrl({
        profile_photos: [MANAGED_B, MANAGED],
        avatar_url: MANAGED,
        echo_preset: ECHO,
      }),
    ).toBe(MANAGED_B);
  });

  it("5. Deleting primary → next qualifying photo promoted", () => {
    const afterDelete = listQualifyingUploadedProfilePhotos([
      MANAGED_B,
      GOOGLE,
    ]);
    expect(afterDelete).toEqual([MANAGED_B]);
    expect(
      resolvePrimaryProfileFaceUrl({
        profile_photos: afterDelete,
        avatar_url: GOOGLE,
        echo_preset: ECHO,
      }),
    ).toBe(MANAGED_B);
  });

  it("6. Deleting last photo → Echo fallback", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        profile_photos: [GOOGLE],
        avatar_url: GOOGLE,
        echo_preset: ECHO,
      }),
    ).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        profile_photos: [],
        avatar_url: null,
        echo_preset: ECHO,
      }),
    ).toBe(ECHO);
  });

  it("7. Google URL remains in legacy row → correct BottomTab presentation", () => {
    // Mirrors QA: avatar_url + photos[0] Google, photos[1] upload.
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        profile_photos: [GOOGLE, UPLOADED],
        echo_preset: "preset:owl_03",
      }),
    ).toBe(UPLOADED);

    const qaUpload =
      "035c847b-0048-4fc7-9cef-0b504153cce4/avatar/15669375-5981-443a-9637-12ab14203411.webp";
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        profile_photos: [GOOGLE, qaUpload],
        echo_preset: "preset:owl_03",
      }),
    ).toBe(qaUpload);
  });

  it("8. New upload normalizes managed-own ordering for write", () => {
    const owner = "11111111-1111-4111-8111-111111111111";
    expect(
      normalizeQualifyingProfilePhotosForWrite(
        [GOOGLE, MANAGED, MANAGED_B, ECHO, MANAGED],
        owner,
      ),
    ).toEqual([MANAGED, MANAGED_B]);
    expect(
      normalizeQualifyingProfilePhotosForWrite(
        [GOOGLE, UPLOADED, GOOGLE],
        owner,
      ),
    ).toEqual([]);
  });

  it("9. Write normalization rejects external and cross-user references", () => {
    const owner = "11111111-1111-4111-8111-111111111111";
    const other = "22222222-2222-4222-8222-222222222222/avatar/x.webp";
    expect(
      normalizeQualifyingProfilePhotosForWrite(
        [UPLOADED, other, GOOGLE, ECHO, MANAGED, MANAGED_B, MANAGED],
        owner,
      ),
    ).toEqual([MANAGED, MANAGED_B]);
  });

  it("10. Write normalization preserves order and three-photo maximum", () => {
    const owner = "11111111-1111-4111-8111-111111111111";
    const c = `${owner}/avatar/uuid-c.webp`;
    const d = `${owner}/avatar/uuid-d.webp`;
    expect(
      normalizeQualifyingProfilePhotosForWrite(
        [MANAGED_B, MANAGED, c, d],
        owner,
      ),
    ).toEqual([MANAGED_B, MANAGED, c]);
  });

  it("11. Loadable HTTPS display helpers remain unchanged", () => {
    expect(listQualifyingUploadedProfilePhotos([UPLOADED])).toEqual([UPLOADED]);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: GOOGLE,
        profile_photos: [GOOGLE, UPLOADED],
        echo_preset: ECHO,
      }),
    ).toBe(UPLOADED);
  });
});
