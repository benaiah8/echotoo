/**
 * @vitest-environment jsdom
 * Arch-5A.2 — Search / Admin compact profile identity mapping.
 */
import { describe, expect, it } from "vitest";
import { profileSearchRowToAvatarProps } from "../api/queries/searchProfiles";
import { mapAdminAssignmentTargetProfile } from "../api/services/adminPosts";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "./avatarCache";
import { resolvePrimaryProfileFaceUrl } from "./avatarDisplayUrl";
import { patchPostAuthorForProfileUpdate } from "./profileAuthorSync";
import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FACE = `${USER_A}/avatar/face.webp`;
const FACE_2 = `${USER_A}/avatar/face-2.webp`;
const ECHO = "preset:owl_04";
const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const LEGACY = "https://cdn.example.com/legacy-avatar.jpg";

describe("Arch-5A.2 search mapper identity", () => {
  it("1. managed-photo search row → Avatar props", () => {
    const props = profileSearchRowToAvatarProps({
      user_id: USER_A,
      display_name: "Mina",
      username: "mina",
      avatar_url: FACE,
      echo_preset: ECHO,
    });
    expect(props.userId).toBe(USER_A);
    expect(props.url).toBe(FACE);
    expect(props.echoPreset).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: props.url,
        echo_preset: props.echoPreset,
        profile_photos: null,
      }),
    ).toBe(FACE);
  });

  it("2. Echo-only search result", () => {
    const props = profileSearchRowToAvatarProps({
      user_id: USER_A,
      display_name: "Mina",
      avatar_url: null,
      echo_preset: ECHO,
    });
    expect(props.url).toBeNull();
    expect(props.echoPreset).toBe(ECHO);
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: props.url,
        echo_preset: props.echoPreset,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });

  it("3–4. Google-only vs Google with uploaded photo", () => {
    const googleOnly = resolvePrimaryProfileFaceUrl({
      avatar_url: GOOGLE,
      echo_preset: ECHO,
      profile_photos: null,
    });
    expect(googleOnly).toBe(ECHO);

    const withUpload = resolvePrimaryProfileFaceUrl({
      avatar_url: GOOGLE,
      echo_preset: ECHO,
      profile_photos: [FACE],
    });
    expect(withUpload).toBe(FACE);
  });

  it("5–6. legacy HTTPS / missing image", () => {
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: LEGACY,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBe(LEGACY);

    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: null,
        echo_preset: null,
        profile_photos: null,
      }),
    ).toBeUndefined();
  });

  it("7–8. mapper retains Echo; correct userId", () => {
    const props = profileSearchRowToAvatarProps({
      user_id: USER_A,
      avatar_url: FACE,
      echo_preset: ECHO,
    });
    expect(props.userId).toBe(USER_A);
    expect(props.echoPreset).toBe(ECHO);

    const omitted = profileSearchRowToAvatarProps({
      user_id: USER_A,
      avatar_url: FACE,
    });
    expect(omitted).not.toHaveProperty("echoPreset");
  });
});

describe("Arch-5A.2 Admin assignment identity", () => {
  it("9–11. Assign candidate + recent target mapping", () => {
    const withPhoto = mapAdminAssignmentTargetProfile({
      id: "prof-1",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
    });
    expect(withPhoto.avatar_url).toBe(FACE);
    expect(withPhoto.echo_preset).toBe(ECHO);
    expect(withPhoto.user_id).toBe(USER_A);

    const echoOnly = mapAdminAssignmentTargetProfile({
      id: "prof-2",
      user_id: USER_B,
      username: "pat",
      display_name: "Pat",
      avatar_url: null,
      echo_preset: ECHO,
    });
    expect(echoOnly.avatar_url).toBeNull();
    expect(echoOnly.echo_preset).toBe(ECHO);

    const avatarProps = profileSearchRowToAvatarProps(withPhoto);
    expect(avatarProps.userId).toBe(USER_A);
    expect(avatarProps.echoPreset).toBe(ECHO);
  });

  it("12. same user resolves consistently across Search and Admin mappers", () => {
    const search = profileSearchRowToAvatarProps({
      user_id: USER_A,
      avatar_url: FACE,
      echo_preset: ECHO,
      display_name: "Mina",
    });
    const admin = profileSearchRowToAvatarProps(
      mapAdminAssignmentTargetProfile({
        id: "prof-1",
        user_id: USER_A,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE,
        echo_preset: ECHO,
      }),
    );
    expect(admin.userId).toBe(search.userId);
    expect(admin.url).toBe(search.url);
    expect(admin.echoPreset).toBe(search.echoPreset);
  });

  it("13. photo removal does not resurrect stale cached face via thin map", () => {
    setCachedAvatar(USER_A, FACE);
    clearCachedAvatar(USER_A);
    const row = mapAdminAssignmentTargetProfile({
      id: "prof-1",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: null,
      echo_preset: ECHO,
    });
    expect(row.avatar_url).toBeNull();
    expect(getCachedAvatar(USER_A)).toBeNull();
    // Compact resolution uses Echo, not the cleared upload.
    expect(
      resolvePrimaryProfileFaceUrl({
        avatar_url: row.avatar_url,
        echo_preset: row.echo_preset,
        profile_photos: null,
      }),
    ).toBe(ECHO);
  });

  it("14–15. identical map is stable; thin row does not invent echo/removal", () => {
    const a = mapAdminAssignmentTargetProfile({
      id: "prof-1",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
    });
    const b = mapAdminAssignmentTargetProfile({
      id: "prof-1",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
    });
    expect(a).toEqual(b);

    const thin = mapAdminAssignmentTargetProfile({
      id: "prof-1",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
    });
    expect(thin).not.toHaveProperty("echo_preset");
    expect(thin.avatar_url).toBe(FACE);
  });

  it("16. account A→B subject isolation on author patch", () => {
    const post = {
      author_id: USER_B,
      author: {
        id: "pb",
        username: "pat",
        display_name: "Pat",
        avatar_url: `${USER_B}/a.webp`,
        echo_preset: ECHO,
      },
    };
    const patched = patchPostAuthorForProfileUpdate(post, {
      id: "pa",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_2,
      echo_preset_included: true,
      echo_preset: null,
      profile_photos_included: true,
      profile_photos: [FACE_2],
    });
    expect(patched).toBeNull();
  });

  it("17–18. search/admin mapping does not change selection identity keys", () => {
    const row = mapAdminAssignmentTargetProfile({
      id: "prof-1",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
    });
    // Selection / transfer keys remain auth user_id and profile id.
    expect(row.user_id).toBe(USER_A);
    expect(row.id).toBe("prof-1");
  });

  it("20. Phase C participation eligibility unchanged by compact mappers", () => {
    const row = mapAdminAssignmentTargetProfile({
      id: "prof-1",
      user_id: USER_A,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
    });
    expect(row).not.toHaveProperty("has_managed_own_uploaded_profile_photo");
    // Eligibility still requires managed-own photo list — not compact avatar_url alone.
    expect(hasManagedOwnUploadedProfilePhoto([FACE], USER_A)).toBe(true);
    expect(hasManagedOwnUploadedProfilePhoto([], USER_A)).toBe(false);
  });
});

describe("Arch-5A.2 ownership transfer author payload", () => {
  it("transfer author patch retains Echo when present", () => {
    const author = {
      id: "prof-1",
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE,
      echo_preset: ECHO,
    };
    const post = {
      author_id: USER_A,
      author: {
        id: "old",
        username: "old",
        display_name: "Old",
        avatar_url: null,
        echo_preset: null,
      },
    };
    const next = patchPostAuthorForProfileUpdate(post, {
      id: author.id,
      user_id: USER_A,
      username: author.username,
      display_name: author.display_name,
      avatar_url: author.avatar_url,
      echo_preset_included: true,
      echo_preset: author.echo_preset,
    });
    expect(next?.author).toMatchObject({
      avatar_url: FACE,
      echo_preset: ECHO,
    });
  });
});
