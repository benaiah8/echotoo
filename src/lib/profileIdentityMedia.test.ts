import { describe, expect, it } from "vitest";
import {
  deterministicEchoPresetForIdentity,
  resolveDisplayEchoPreset,
  resolveProfileIdentityMedia,
  stableIdentityHash,
} from "./profileIdentityMedia";
import { isAvatarPresetValue } from "./avatarPresets";

describe("resolveProfileIdentityMedia", () => {
  it("A. real photos + Echo — carousel is photos only, Echo not appended", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: ["a.webp", "b.webp", "c.webp"],
      echo_preset: "preset:owl_04",
      avatar_url: "a.webp",
    });
    expect(result.kind).toBe("photos");
    expect(result.photos).toEqual(["a.webp", "b.webp", "c.webp"]);
    expect(result.echoPreset).toBe("preset:owl_04");
    expect(result.photos).not.toContain("preset:owl_04");
    expect(result.primaryPhoto).toBe("a.webp");
  });

  it("B. no photos + Echo — Echo fallback", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [],
      echo_preset: "preset:owl_02",
      avatar_url: null,
    });
    expect(result.kind).toBe("echo");
    expect(result.photos).toEqual([]);
    expect(result.echoPreset).toBe("preset:owl_02");
    expect(result.fallbackAvatar).toBe("preset:owl_02");
  });

  it("C. no photos, no Echo, legacy real avatar — legacy-photo", () => {
    const legacy = "user/avatar/photo.webp";
    const result = resolveProfileIdentityMedia({
      profile_photos: [],
      echo_preset: null,
      avatar_url: legacy,
    });
    expect(result.kind).toBe("legacy-photo");
    expect(result.photos).toEqual([]);
    expect(result.primaryPhoto).toBe(legacy);
    expect(result.fallbackAvatar).toBe(legacy);
  });

  it("D. preset avatar_url without echo_preset — Echo fallback", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [],
      echo_preset: null,
      avatar_url: "preset:owl_04",
    });
    expect(result.kind).toBe("echo");
    expect(result.echoPreset).toBe("preset:owl_04");
    expect(result.photos).toEqual([]);
  });

  it("E. everything empty — empty kind", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [],
      echo_preset: null,
      avatar_url: null,
    });
    expect(result.kind).toBe("empty");
    expect(result.photos).toEqual([]);
    expect(result.primaryPhoto).toBeNull();
    expect(result.echoPreset).toBeNull();
    expect(result.fallbackAvatar).toBeNull();
  });

  it("normalizes missing profile_photos and echo_preset (pre-P1 payloads)", () => {
    const result = resolveProfileIdentityMedia({
      avatar_url: "user/avatar/only.webp",
    });
    expect(result.kind).toBe("legacy-photo");
    expect(result.photos).toEqual([]);
  });

  const GOOGLE =
    "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
  const MANAGED = "11111111-1111-4111-8111-111111111111/avatar/face.webp";
  const MANAGED_B = "11111111-1111-4111-8111-111111111111/avatar/face-b.webp";
  const LEGACY = "https://cdn.example.com/legacy-face.webp";
  const ECHO = "preset:owl_03";

  it("Arch-2: managed photo selected as primary over Google avatar_url", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [MANAGED],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    });
    expect(result.kind).toBe("photos");
    expect(result.primaryPhoto).toBe(MANAGED);
    expect(result.photos).toEqual([MANAGED]);
    expect(result.fallbackAvatar).toBe(MANAGED);
  });

  it("Arch-2: supported legacy HTTPS photo displayed", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [LEGACY],
      avatar_url: LEGACY,
      echo_preset: null,
    });
    expect(result.kind).toBe("photos");
    expect(result.primaryPhoto).toBe(LEGACY);
  });

  it("Arch-2: Google-only photo excluded → empty without Echo", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [GOOGLE],
      avatar_url: GOOGLE,
      echo_preset: null,
    });
    expect(result.kind).toBe("empty");
    expect(result.primaryPhoto).toBeNull();
    expect(result.photos).toEqual([]);
  });

  it("Arch-2: Google-only + Echo falls back to Echo (no Google primary)", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [GOOGLE],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    });
    expect(result.kind).toBe("echo");
    expect(result.primaryPhoto).toBeNull();
    expect(result.echoPreset).toBe(ECHO);
    expect(result.fallbackAvatar).toBe(ECHO);
  });

  it("Arch-2: Google + managed photo selects managed and drops Google from carousel", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [GOOGLE, MANAGED, MANAGED_B],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    });
    expect(result.kind).toBe("photos");
    expect(result.photos).toEqual([MANAGED, MANAGED_B]);
    expect(result.primaryPhoto).toBe(MANAGED);
    expect(result.photos).not.toContain(GOOGLE);
  });

  it("Arch-2: mixed array preserves supported ordering", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [GOOGLE, LEGACY, MANAGED],
      avatar_url: null,
      echo_preset: null,
    });
    expect(result.photos).toEqual([LEGACY, MANAGED]);
    expect(result.primaryPhoto).toBe(LEGACY);
  });

  it("Arch-2: Google-only legacy avatar_url without photos → empty", () => {
    const result = resolveProfileIdentityMedia({
      profile_photos: [],
      avatar_url: GOOGLE,
      echo_preset: null,
    });
    expect(result.kind).toBe("empty");
    expect(result.primaryPhoto).toBeNull();
  });

  it("Arch-2: same candidate payload is stable across repeated resolve", () => {
    const source = {
      profile_photos: [GOOGLE, MANAGED],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    };
    expect(resolveProfileIdentityMedia(source)).toEqual(
      resolveProfileIdentityMedia(source),
    );
  });

  it("Arch-2: incomplete payload does not invent empty authoritative photos", () => {
    const result = resolveProfileIdentityMedia({});
    expect(result.kind).toBe("empty");
    expect(result.photos).toEqual([]);
  });

  it("Arch-2B: three leading rejects do not hide three later managed photos", () => {
    const p1 = "11111111-1111-4111-8111-111111111111/avatar/a.webp";
    const p2 = "11111111-1111-4111-8111-111111111111/avatar/b.webp";
    const p3 = "11111111-1111-4111-8111-111111111111/avatar/c.webp";
    const result = resolveProfileIdentityMedia({
      profile_photos: [GOOGLE, GOOGLE, "preset:owl_01", p1, p2, p3],
      avatar_url: GOOGLE,
      echo_preset: ECHO,
    });
    expect(result.kind).toBe("photos");
    expect(result.photos).toEqual([p1, p2, p3]);
    expect(result.primaryPhoto).toBe(p1);
  });
});

describe("resolveDisplayEchoPreset", () => {
  it("A. stored echo_preset → exact stored preset", () => {
    expect(
      resolveDisplayEchoPreset({
        echo_preset: "preset:owl_07",
        avatar_url: "user/avatar/photo.webp",
        user_id: "user-abc",
      }),
    ).toBe("preset:owl_07");
  });

  it("B. legacy preset avatar_url → exact legacy preset", () => {
    expect(
      resolveDisplayEchoPreset({
        echo_preset: null,
        avatar_url: "preset:owl_04",
        user_id: "user-legacy",
      }),
    ).toBe("preset:owl_04");
  });

  it("C. same user_id called repeatedly → same deterministic Echo", () => {
    const source = {
      echo_preset: null,
      avatar_url: "user/avatar/only.webp",
      profile_photos: ["user/avatar/only.webp"],
      user_id: "stable-user-111",
    };
    const first = resolveDisplayEchoPreset(source);
    const second = resolveDisplayEchoPreset(source);
    expect(first).toBeTruthy();
    expect(first).toBe(second);
    expect(isAvatarPresetValue(first)).toBe(true);
  });

  it("D. different IDs → deterministic valid presets", () => {
    const a = resolveDisplayEchoPreset({
      echo_preset: null,
      avatar_url: null,
      user_id: "user-alpha",
    });
    const b = resolveDisplayEchoPreset({
      echo_preset: null,
      avatar_url: null,
      user_id: "user-beta",
    });
    expect(isAvatarPresetValue(a)).toBe(true);
    expect(isAvatarPresetValue(b)).toBe(true);
  });

  it("E. real photo + null Echo → deterministic fallback", () => {
    const result = resolveDisplayEchoPreset({
      profile_photos: ["uid/avatar/face.webp"],
      echo_preset: null,
      avatar_url: "uid/avatar/face.webp",
      user_id: "photo-only-user",
    });
    expect(isAvatarPresetValue(result)).toBe(true);
    expect(result).not.toBe("uid/avatar/face.webp");
  });

  it("F. stored Echo supplied → stored Echo overrides fallback", () => {
    const userId = "photo-only-user";
    const fallback = resolveDisplayEchoPreset({
      echo_preset: null,
      user_id: userId,
    });
    const stored = resolveDisplayEchoPreset({
      echo_preset: "preset:owl_01",
      user_id: userId,
    });
    expect(stored).toBe("preset:owl_01");
    expect(stored).not.toBe(fallback);
  });

  it("G. no user_id but profile id → stable profile-id fallback", () => {
    const source = {
      echo_preset: null,
      avatar_url: null,
      profile_id: "profile-row-999",
    };
    expect(resolveDisplayEchoPreset(source)).toBe(
      resolveDisplayEchoPreset(source),
    );
    expect(
      resolveDisplayEchoPreset({
        ...source,
        user_id: "auth-user-1",
      }),
    ).not.toBe(resolveDisplayEchoPreset(source));
  });
});

describe("stableIdentityHash", () => {
  it("returns the same hash for the same input", () => {
    expect(stableIdentityHash("user-abc")).toBe(stableIdentityHash("user-abc"));
  });
});

describe("deterministicEchoPresetForIdentity", () => {
  it("maps identity to a bundled preset token", () => {
    const preset = deterministicEchoPresetForIdentity("any-user");
    expect(preset?.startsWith("preset:")).toBe(true);
  });
});
