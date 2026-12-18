import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPhotoPromptCadenceForTests,
} from "./peoplePhotoPromptCadence";
import {
  PEOPLE_PHOTO_PROMPT_ENABLED,
  PHOTO_PROMPT_INTERVAL_BY_COUNT,
  isPeopleParticipationPhotoPromptIntent,
  openRequiredPhotoParticipationPrompt,
  qualifyingUploadedPhotoCount,
  resolvePhotoPromptOffer,
  resolveRequiredPhotoParticipation,
  resolveViewerPhotoEligibility,
  shouldOfferContextualPhotoPrompt,
  shouldStopContextualPhotoReminders,
  viewerHasRequiredProfilePhoto,
} from "./peoplePhotoPromptPolicy";
import {
  closePairUpPhotoPrompt,
  getPairUpPhotoPromptState,
  isPairUpPhotoPromptOpen,
} from "./pairUpPhotoPromptStore";

const GOOGLE =
  "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c";
const ECHO = "preset:owl_01";
const HTTPS = "https://cdn.example.com/user-upload.webp";
const USER_ID = "policy-user";
const MANAGED = `${USER_ID}/avatar/photo1.webp`;
const MANAGED_B = `${USER_ID}/avatar/photo2.webp`;
const MANAGED_C = `${USER_ID}/avatar/photo3.webp`;
const OTHER_MANAGED = "other-user/avatar/photo1.webp";
const TRAVERSAL = `${USER_ID}/avatar/../secret.webp`;
import {
  setPeoplePhotoPromptBypass,
  resetPeoplePhotoPromptSession,
} from "./peoplePhotoPromptSession";

const PROFILE_ID = "policy-profile";
const OTHER_USER = "other-user";
const OTHER_PROFILE = "other-profile";

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  resetPeoplePhotoPromptSession();
  clearPhotoPromptCadenceForTests(USER_ID);
  clearPhotoPromptCadenceForTests(OTHER_USER);
  closePairUpPhotoPrompt();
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

function seedCachedProfile(
  photos: string[] = [],
  opts: { userId?: string; profileId?: string; photosKnown?: boolean } = {},
): void {
  const userId = opts.userId ?? USER_ID;
  const profileId = opts.profileId ?? PROFILE_ID;
  storage.set("my_profile_id", profileId);
  const existingRaw = storage.get("profile_cache");
  const existing = existingRaw
    ? (JSON.parse(existingRaw) as Record<string, unknown>)
    : {};
  storage.set(
    "profile_cache",
    JSON.stringify({
      ...existing,
      [profileId]: {
        id: profileId,
        user_id: userId,
        profile_photos: photos,
        profile_photos_known: opts.photosKnown ?? true,
        timestamp: Date.now(),
      },
    }),
  );
}

describe("PHOTO_PROMPT_INTERVAL_BY_COUNT", () => {
  it("re-exports production cadence constants", () => {
    expect(PHOTO_PROMPT_INTERVAL_BY_COUNT[0]).toBe(3);
    expect(PHOTO_PROMPT_INTERVAL_BY_COUNT[1]).toBe(5);
    expect(PHOTO_PROMPT_INTERVAL_BY_COUNT[2]).toBe(20);
  });
});

describe("resolveViewerPhotoEligibility", () => {
  it("returns unknown on cache miss", () => {
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("unknown");
    expect(viewerHasRequiredProfilePhoto(USER_ID)).toBe(false);
  });

  it("returns unknown for thin primes (photos not authoritative)", () => {
    seedCachedProfile([], { photosKnown: false });
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("unknown");
  });

  it("returns no-photo for empty profile_photos", () => {
    seedCachedProfile([]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
    expect(viewerHasRequiredProfilePhoto(USER_ID)).toBe(false);
  });

  it("returns no-photo for Echo-only preset values in profile_photos", () => {
    seedCachedProfile([ECHO]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
    expect(qualifyingUploadedPhotoCount([ECHO], USER_ID)).toBe(0);
  });

  it("returns no-photo for Google-only OAuth avatar URL", () => {
    seedCachedProfile([GOOGLE]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
    expect(viewerHasRequiredProfilePhoto(USER_ID)).toBe(false);
    expect(qualifyingUploadedPhotoCount([GOOGLE], USER_ID)).toBe(0);
  });

  it("returns no-photo for arbitrary HTTPS-only profile", () => {
    seedCachedProfile([HTTPS]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
    expect(viewerHasRequiredProfilePhoto(USER_ID)).toBe(false);
    expect(qualifyingUploadedPhotoCount([HTTPS], USER_ID)).toBe(0);
  });

  it("returns no-photo for other-user managed path", () => {
    seedCachedProfile([OTHER_MANAGED]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
  });

  it("returns no-photo for malformed/traversal managed path", () => {
    seedCachedProfile([TRAVERSAL]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
  });

  it("returns eligible for own managed storage upload path", () => {
    seedCachedProfile([MANAGED]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("eligible");
    expect(viewerHasRequiredProfilePhoto(USER_ID)).toBe(true);
  });

  it("returns eligible when Google URL coexists with a valid managed upload", () => {
    seedCachedProfile([GOOGLE, MANAGED]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("eligible");
    expect(qualifyingUploadedPhotoCount([GOOGLE, MANAGED], USER_ID)).toBe(1);
  });

  it("returns eligible for 2 and 3 managed uploads", () => {
    seedCachedProfile([MANAGED, MANAGED_B]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("eligible");
    expect(qualifyingUploadedPhotoCount([MANAGED, MANAGED_B], USER_ID)).toBe(2);
    seedCachedProfile([MANAGED, MANAGED_B, MANAGED_C]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("eligible");
    expect(
      qualifyingUploadedPhotoCount([MANAGED, MANAGED_B, MANAGED_C], USER_ID),
    ).toBe(3);
  });

  it("does not leak eligibility across accounts", () => {
    seedCachedProfile([MANAGED], { userId: USER_ID, profileId: PROFILE_ID });
    seedCachedProfile([], { userId: OTHER_USER, profileId: OTHER_PROFILE });
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("eligible");
    expect(resolveViewerPhotoEligibility(OTHER_USER)).toBe("no-photo");
  });

  it("reflects removal of the final qualifying photo while Google remains", () => {
    seedCachedProfile([GOOGLE, MANAGED]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("eligible");
    seedCachedProfile([GOOGLE]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
  });

  it("reflects removal of the final photo to empty", () => {
    seedCachedProfile([MANAGED]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("eligible");
    seedCachedProfile([]);
    expect(resolveViewerPhotoEligibility(USER_ID)).toBe("no-photo");
  });
});

describe("shouldStopContextualPhotoReminders", () => {
  it("stops at 1+ uploaded photos", () => {
    expect(shouldStopContextualPhotoReminders(0)).toBe(false);
    expect(shouldStopContextualPhotoReminders(1)).toBe(true);
    expect(shouldStopContextualPhotoReminders(2)).toBe(true);
    expect(shouldStopContextualPhotoReminders(3)).toBe(true);
  });
});

describe("isPeopleParticipationPhotoPromptIntent", () => {
  it("treats People tab intents as participation", () => {
    expect(isPeopleParticipationPhotoPromptIntent("people_connect")).toBe(true);
    expect(isPeopleParticipationPhotoPromptIntent("group_up_request")).toBe(
      true,
    );
    expect(isPeopleParticipationPhotoPromptIntent("group_up_create")).toBe(
      true,
    );
    expect(isPeopleParticipationPhotoPromptIntent("open_plan_request")).toBe(
      true,
    );
    expect(isPeopleParticipationPhotoPromptIntent("open_plan_create")).toBe(
      true,
    );
  });

  it("excludes Event/Post pair-up join enrichment", () => {
    expect(isPeopleParticipationPhotoPromptIntent("pair_up_join")).toBe(false);
  });
});

describe("shouldOfferContextualPhotoPrompt", () => {
  it("never offers at 3 photos", () => {
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "people_connect",
        photoCount: 3,
        peopleSessionBypassed: false,
      }),
    ).toBe(false);
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "pair_up_join",
        photoCount: 3,
        peopleSessionBypassed: false,
      }),
    ).toBe(false);
  });

  it("offers on first eligible 0-photo attempt", () => {
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "people_connect",
        photoCount: 0,
        peopleSessionBypassed: false,
      }),
    ).toBe(true);
  });

  it("does not offer once photo count >= 1", () => {
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "group_up_request",
        photoCount: 1,
        peopleSessionBypassed: false,
      }),
    ).toBe(false);
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "group_up_create",
        photoCount: 2,
        peopleSessionBypassed: false,
      }),
    ).toBe(false);
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "pair_up_join",
        photoCount: 1,
        peopleSessionBypassed: false,
      }),
    ).toBe(false);
  });

  it("suppresses People participation when session bypass is active", () => {
    setPeoplePhotoPromptBypass();
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "people_connect",
        photoCount: 0,
        peopleSessionBypassed: true,
      }),
    ).toBe(false);
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "group_up_request",
        photoCount: 0,
        peopleSessionBypassed: true,
      }),
    ).toBe(false);
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "group_up_create",
        photoCount: 0,
        peopleSessionBypassed: true,
      }),
    ).toBe(false);
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "open_plan_request",
        photoCount: 0,
        peopleSessionBypassed: true,
      }),
    ).toBe(false);
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "open_plan_create",
        photoCount: 0,
        peopleSessionBypassed: true,
      }),
    ).toBe(false);
  });

  it("does not suppress Event/Post pair-up join enrichment when bypass is active", () => {
    setPeoplePhotoPromptBypass();
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "pair_up_join",
        photoCount: 0,
        peopleSessionBypassed: true,
      }),
    ).toBe(true);
  });

  it("respects disabled intent flags", () => {
    const original = PEOPLE_PHOTO_PROMPT_ENABLED.people_connect;
    PEOPLE_PHOTO_PROMPT_ENABLED.people_connect = false;
    expect(
      shouldOfferContextualPhotoPrompt({
        userId: USER_ID,
        intent: "people_connect",
        photoCount: 0,
        peopleSessionBypassed: false,
      }),
    ).toBe(false);
    PEOPLE_PHOTO_PROMPT_ENABLED.people_connect = original;
  });
});

describe("resolvePhotoPromptOffer", () => {
  it("returns null on cache miss (unknown — not confirmed zero)", () => {
    expect(
      resolvePhotoPromptOffer(USER_ID, "people_connect", false),
    ).toBeNull();
  });

  it("returns null when cache has ≥1 managed photo (reminder cessation)", () => {
    seedCachedProfile([MANAGED]);
    expect(resolvePhotoPromptOffer(USER_ID, "people_connect", false)).toBeNull();
  });

  it("still offers reminder for HTTPS-only cache (zero managed)", () => {
    seedCachedProfile([HTTPS]);
    expect(resolvePhotoPromptOffer(USER_ID, "people_connect", false)).toEqual({
      profileId: PROFILE_ID,
      userId: USER_ID,
      photos: [HTTPS],
    });
  });

  it("still offers reminder for Google-only cache (zero qualifying)", () => {
    seedCachedProfile([GOOGLE]);
    expect(resolvePhotoPromptOffer(USER_ID, "people_connect", false)).toEqual({
      profileId: PROFILE_ID,
      userId: USER_ID,
      photos: [GOOGLE],
    });
  });

  it("returns profile when cache is warm with zero photos and policy allows", () => {
    seedCachedProfile([]);
    expect(resolvePhotoPromptOffer(USER_ID, "people_connect", false)).toEqual({
      profileId: PROFILE_ID,
      userId: USER_ID,
      photos: [],
    });
  });

  it("returns null when bypass suppresses People participation", () => {
    seedCachedProfile([]);
    expect(resolvePhotoPromptOffer(USER_ID, "group_up_request", true)).toBeNull();
  });

  it("returns profile for pair_up_join even when bypass is active", () => {
    seedCachedProfile([]);
    expect(resolvePhotoPromptOffer(USER_ID, "pair_up_join", true)).toEqual({
      profileId: PROFILE_ID,
      userId: USER_ID,
      photos: [],
    });
  });
});

describe("resolveRequiredPhotoParticipation", () => {
  it("unknown on cache miss — does not authorize", () => {
    expect(resolveRequiredPhotoParticipation(USER_ID)).toEqual({
      status: "unknown",
    });
  });

  it("require_photo for zero uploads", () => {
    seedCachedProfile([]);
    expect(resolveRequiredPhotoParticipation(USER_ID)).toEqual({
      status: "require_photo",
      profile: {
        profileId: PROFILE_ID,
        userId: USER_ID,
        photos: [],
      },
    });
  });

  it("Google/Echo-only remain ineligible", () => {
    seedCachedProfile([GOOGLE]);
    expect(resolveRequiredPhotoParticipation(USER_ID).status).toBe(
      "require_photo",
    );
    seedCachedProfile([ECHO]);
    expect(resolveRequiredPhotoParticipation(USER_ID).status).toBe(
      "require_photo",
    );
  });

  it("allow when ≥1 managed-own upload", () => {
    seedCachedProfile([MANAGED]);
    expect(resolveRequiredPhotoParticipation(USER_ID)).toEqual({
      status: "allow",
    });
    expect(resolvePhotoPromptOffer(USER_ID, "people_connect", false)).toBeNull();
  });

  it("HTTPS-only remains require_photo", () => {
    seedCachedProfile([HTTPS]);
    expect(resolveRequiredPhotoParticipation(USER_ID).status).toBe(
      "require_photo",
    );
  });

  it("opens required prompt once; continue does not auto-mutate", () => {
    seedCachedProfile([]);
    const decision = resolveRequiredPhotoParticipation(USER_ID);
    expect(decision.status).toBe("require_photo");
    if (decision.status !== "require_photo") return;

    expect(
      openRequiredPhotoParticipationPrompt({
        intentKey: "connect:opp:discover",
        profile: decision.profile,
      }),
    ).toBe(true);
    expect(isPairUpPhotoPromptOpen()).toBe(true);
    expect(getPairUpPhotoPromptState().mode).toBe("required");
    expect(
      openRequiredPhotoParticipationPrompt({
        intentKey: "connect:opp:discover",
        profile: decision.profile,
      }),
    ).toBe(false);

    closePairUpPhotoPrompt();
    expect(isPairUpPhotoPromptOpen()).toBe(false);
  });

  it("backend recovery opens distinct recovery state even when soft eligibility is allow", () => {
    seedCachedProfile([MANAGED]);
    expect(resolveRequiredPhotoParticipation(USER_ID).status).toBe("allow");
    const profile = {
      profileId: PROFILE_ID,
      userId: USER_ID,
      photos: [MANAGED],
    };
    expect(
      openRequiredPhotoParticipationPrompt({
        intentKey: "group-up-request:opp-stale-soft",
        profile,
        recovery: true,
      }),
    ).toBe(true);
    const snap = getPairUpPhotoPromptState();
    expect(snap.mode).toBe("required");
    expect(snap.recovery).toBe(true);
    expect(snap.recoveryResolved).toBe(false);
    expect(snap.title).toBe("Update your profile photo");
    closePairUpPhotoPrompt();
  });
});
