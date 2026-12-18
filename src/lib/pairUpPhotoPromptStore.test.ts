import { beforeEach, describe, expect, it, vi } from "vitest";
import { markPhotoPromptShown } from "./peoplePhotoPromptCadence";
import {
  isPeoplePhotoPromptBypassed,
  resetPeoplePhotoPromptSession,
} from "./peoplePhotoPromptSession";
import {
  closePairUpPhotoPrompt,
  continuePairUpPhotoPrompt,
  getPairUpPhotoPromptIntentKey,
  getPairUpPhotoPromptMode,
  getPairUpPhotoPromptPendingPostId,
  getPairUpPhotoPromptState,
  isPairUpPhotoPromptOpen,
  openPairUpPhotoPrompt,
  isPostJoinPhotoPromptIntent,
  tryResolvePhotoPromptRecoveryAfterPhotoWrite,
  updatePairUpPhotoPromptPhotos,
} from "./pairUpPhotoPromptStore";

vi.mock("./peoplePhotoPromptCadence", () => ({
  markPhotoPromptShown: vi.fn(),
}));

const BASE_JOIN_ARGS = {
  intentKey: "join:post-a",
  profileId: "profile-1",
  userId: "user-1",
  photos: [] as string[],
};

describe("pairUpPhotoPromptStore", () => {
  beforeEach(() => {
    closePairUpPhotoPrompt();
    resetPeoplePhotoPromptSession();
    vi.mocked(markPhotoPromptShown).mockClear();
  });

  it("opens with first intent and blocks second open", () => {
    const onContinue = vi.fn();

    expect(openPairUpPhotoPrompt({ ...BASE_JOIN_ARGS, onContinue })).toBe(true);
    expect(isPairUpPhotoPromptOpen()).toBe(true);
    expect(getPairUpPhotoPromptIntentKey()).toBe("join:post-a");
    expect(getPairUpPhotoPromptPendingPostId()).toBe("post-a");

    const second = openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      intentKey: "join:post-b",
      onContinue: vi.fn(),
    });
    expect(second).toBe(false);
    expect(getPairUpPhotoPromptPendingPostId()).toBe("post-a");
  });

  it("first intent wins across Group Up create and connect", () => {
    closePairUpPhotoPrompt();
    expect(
      openPairUpPhotoPrompt({
        intentKey: "group-up-create:post-a",
        profileId: "profile-1",
        userId: "user-1",
        photos: [],
        onContinue: vi.fn(),
      }),
    ).toBe(true);

    expect(
      openPairUpPhotoPrompt({
        intentKey: "connect:cand-b:my_plans",
        profileId: "profile-1",
        userId: "user-1",
        photos: [],
        onContinue: vi.fn(),
      }),
    ).toBe(false);
    expect(getPairUpPhotoPromptIntentKey()).toBe("group-up-create:post-a");
  });

  it("Continue anyway on group-up-create intent sets People-session bypass", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({
      intentKey: "group-up-create:post-a",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["a.jpg"],
      onContinue,
    });
    continuePairUpPhotoPrompt();
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(isPeoplePhotoPromptBypassed()).toBe(true);
  });

  it("dismiss (close) fires onDismiss once; Continue does not", () => {
    const onContinue = vi.fn();
    const onDismiss = vi.fn();
    openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      intentKey: "connect:opp-1:discover",
      onContinue,
      onDismiss,
    });
    closePairUpPhotoPrompt();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();

    onDismiss.mockClear();
    openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      intentKey: "connect:opp-2:discover",
      onContinue,
      onDismiss,
    });
    continuePairUpPhotoPrompt();
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("close on group-up-create intent does not set bypass", () => {
    openPairUpPhotoPrompt({
      intentKey: "group-up-create:post-a",
      profileId: "profile-1",
      userId: "user-1",
      photos: [],
      onContinue: vi.fn(),
    });
    closePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("group-up-create continue with 3 managed photos does not set bypass", () => {
    const three = [
      "user-1/avatar/a.webp",
      "user-1/avatar/b.webp",
      "user-1/avatar/c.webp",
    ];
    openPairUpPhotoPrompt({
      intentKey: "group-up-create:post-a",
      profileId: "profile-1",
      userId: "user-1",
      photos: three,
      onContinue: vi.fn(),
    });
    updatePairUpPhotoPromptPhotos(three);
    continuePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("first intent wins across Pair Up connect and Group Up request", () => {
    closePairUpPhotoPrompt();
    expect(
      openPairUpPhotoPrompt({
        intentKey: "group-up-request:opp-a",
        profileId: "profile-1",
        userId: "user-1",
        photos: [],
        onContinue: vi.fn(),
      }),
    ).toBe(true);

    expect(
      openPairUpPhotoPrompt({
        intentKey: "connect:cand-b:my_plans",
        profileId: "profile-1",
        userId: "user-1",
        photos: [],
        onContinue: vi.fn(),
      }),
    ).toBe(false);
    expect(getPairUpPhotoPromptIntentKey()).toBe("group-up-request:opp-a");
  });

  it("close does not invoke continue", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({ ...BASE_JOIN_ARGS, onContinue });
    closePairUpPhotoPrompt();
    expect(onContinue).not.toHaveBeenCalled();
    expect(isPairUpPhotoPromptOpen()).toBe(false);
  });

  it("continue invokes callback exactly once then resets", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({ ...BASE_JOIN_ARGS, onContinue });
    continuePairUpPhotoPrompt();
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(isPairUpPhotoPromptOpen()).toBe(false);
  });

  it("Continue anyway on connect intent sets People-session bypass", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({
      intentKey: "connect:opp-1:my_plans",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["a.jpg"],
      onContinue,
    });
    continuePairUpPhotoPrompt();
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(isPeoplePhotoPromptBypassed()).toBe(true);
  });

  it("Continue anyway on group-up-request intent sets People-session bypass", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({
      intentKey: "group-up-request:opp-1",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["a.jpg"],
      onContinue,
    });
    continuePairUpPhotoPrompt();
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(isPeoplePhotoPromptBypassed()).toBe(true);
  });

  it("close on connect intent does not set bypass", () => {
    openPairUpPhotoPrompt({
      intentKey: "connect:opp-1:my_plans",
      profileId: "profile-1",
      userId: "user-1",
      photos: [],
      onContinue: vi.fn(),
    });
    closePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("close on group-up-request intent does not set bypass", () => {
    openPairUpPhotoPrompt({
      intentKey: "group-up-request:opp-1",
      profileId: "profile-1",
      userId: "user-1",
      photos: [],
      onContinue: vi.fn(),
    });
    closePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("connect continue with 3 managed photos does not set bypass", () => {
    const three = [
      "user-1/avatar/a.webp",
      "user-1/avatar/b.webp",
      "user-1/avatar/c.webp",
    ];
    openPairUpPhotoPrompt({
      intentKey: "connect:opp-1:discover",
      profileId: "profile-1",
      userId: "user-1",
      photos: three,
      onContinue: vi.fn(),
    });
    updatePairUpPhotoPromptPhotos(three);
    continuePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("group-up-request continue with 3 managed photos does not set bypass", () => {
    const three = [
      "user-1/avatar/a.webp",
      "user-1/avatar/b.webp",
      "user-1/avatar/c.webp",
    ];
    openPairUpPhotoPrompt({
      intentKey: "group-up-request:opp-1",
      profileId: "profile-1",
      userId: "user-1",
      photos: three,
      onContinue: vi.fn(),
    });
    updatePairUpPhotoPromptPhotos(three);
    continuePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("join continue does not set People-session bypass", () => {
    openPairUpPhotoPrompt({ ...BASE_JOIN_ARGS, onContinue: vi.fn() });
    continuePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("production open marks cadence shown", () => {
    openPairUpPhotoPrompt({ ...BASE_JOIN_ARGS, onContinue: vi.fn() });
    expect(markPhotoPromptShown).toHaveBeenCalledWith("user-1", 0);
  });

  it("post-join enrichment intent is recognized and has no pending post join", () => {
    openPairUpPhotoPrompt({
      intentKey: "join-done:post-a",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["a.jpg"],
      onContinue: vi.fn(),
    });
    expect(isPostJoinPhotoPromptIntent(getPairUpPhotoPromptIntentKey())).toBe(
      true,
    );
    expect(getPairUpPhotoPromptPendingPostId()).toBe(null);
    continuePairUpPhotoPrompt();
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("defaults to reminder mode", () => {
    openPairUpPhotoPrompt({ ...BASE_JOIN_ARGS, onContinue: vi.fn() });
    expect(getPairUpPhotoPromptMode()).toBe("reminder");
  });

  it("required mode opens with required title and skips cadence mark", () => {
    openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      mode: "required",
      onContinue: vi.fn(),
    });
    expect(getPairUpPhotoPromptMode()).toBe("required");
    expect(getPairUpPhotoPromptState().title).toBe(
      "Find people to make plans with",
    );
    expect(getPairUpPhotoPromptState().description).toContain(
      "Add a profile photo to keep discovering people",
    );
    expect(markPhotoPromptShown).not.toHaveBeenCalled();
  });

  it("required mode refuses continue unlock without a photo", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      mode: "required",
      onContinue,
    });
    expect(continuePairUpPhotoPrompt()).toBe(false);
    expect(onContinue).not.toHaveBeenCalled();
    expect(isPairUpPhotoPromptOpen()).toBe(true);
  });

  it("required mode refuses continue when only a Google OAuth avatar is present", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      photos: [
        "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c",
      ],
      mode: "required",
      onContinue,
    });
    expect(continuePairUpPhotoPrompt()).toBe(false);
    expect(onContinue).not.toHaveBeenCalled();
    expect(isPairUpPhotoPromptOpen()).toBe(true);
  });

  it("required mode unlocks after persisted managed photo without setting reminder bypass", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({
      intentKey: "connect:opp-1:discover",
      profileId: "profile-1",
      userId: "user-1",
      photos: [],
      mode: "required",
      onContinue,
    });
    // Failed persistence → still empty → still locked
    updatePairUpPhotoPromptPhotos([]);
    expect(continuePairUpPhotoPrompt()).toBe(false);
    expect(onContinue).not.toHaveBeenCalled();
    expect(isPairUpPhotoPromptOpen()).toBe(true);

    // HTTPS-only still locked
    updatePairUpPhotoPromptPhotos(["https://cdn.example.com/a.jpg"]);
    expect(continuePairUpPhotoPrompt()).toBe(false);
    expect(onContinue).not.toHaveBeenCalled();
    expect(isPairUpPhotoPromptOpen()).toBe(true);

    // Successful managed persistence → eligible → continue once
    updatePairUpPhotoPromptPhotos(["user-1/avatar/a.webp"]);
    expect(continuePairUpPhotoPrompt()).toBe(true);
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(isPairUpPhotoPromptOpen()).toBe(false);
    expect(isPeoplePhotoPromptBypassed()).toBe(false);
  });

  it("recovery: forged managed path cannot unlock Continue without write signal", () => {
    const onContinue = vi.fn();
    const forged = "user-1/avatar/forged.webp";
    openPairUpPhotoPrompt({
      intentKey: "connect:opp-1:discover",
      profileId: "profile-1",
      userId: "user-1",
      photos: [forged],
      mode: "required",
      recovery: true,
      onContinue,
    });
    expect(getPairUpPhotoPromptState().recovery).toBe(true);
    expect(getPairUpPhotoPromptState().recoveryResolved).toBe(false);
    expect(continuePairUpPhotoPrompt()).toBe(false);
    expect(onContinue).not.toHaveBeenCalled();

    // Cache-only photo update (same or new string) without write signal
    updatePairUpPhotoPromptPhotos([forged]);
    expect(continuePairUpPhotoPrompt()).toBe(false);
    updatePairUpPhotoPromptPhotos(["user-1/avatar/other.webp"]);
    expect(continuePairUpPhotoPrompt()).toBe(false);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("recovery: unrelated profile update / other-user write cannot resolve", () => {
    openPairUpPhotoPrompt({
      intentKey: "connect:opp-1:discover",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["user-1/avatar/forged.webp"],
      mode: "required",
      recovery: true,
      onContinue: vi.fn(),
    });
    expect(
      tryResolvePhotoPromptRecoveryAfterPhotoWrite({
        userId: "other-user",
        photos: ["other-user/avatar/new.webp"],
      }),
    ).toBe(false);
    expect(getPairUpPhotoPromptState().recoveryResolved).toBe(false);

    // Same rejected path rewritten — not a new managed object
    expect(
      tryResolvePhotoPromptRecoveryAfterPhotoWrite({
        userId: "user-1",
        photos: ["user-1/avatar/forged.webp"],
      }),
    ).toBe(false);
    expect(getPairUpPhotoPromptState().recoveryResolved).toBe(false);
  });

  it("recovery: same-user new managed write unlocks Continue once", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({
      intentKey: "group-up-request:opp-1",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["user-1/avatar/forged.webp"],
      mode: "required",
      recovery: true,
      onContinue,
    });
    expect(
      tryResolvePhotoPromptRecoveryAfterPhotoWrite({
        userId: "user-1",
        photos: ["user-1/avatar/fresh.webp"],
      }),
    ).toBe(true);
    expect(getPairUpPhotoPromptState().recoveryResolved).toBe(true);
    expect(continuePairUpPhotoPrompt()).toBe(true);
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(isPairUpPhotoPromptOpen()).toBe(false);
  });

  it("recovery: dismiss clears recovery; reopen starts unresolved", () => {
    openPairUpPhotoPrompt({
      intentKey: "join:post-a",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["user-1/avatar/forged.webp"],
      mode: "required",
      recovery: true,
      onContinue: vi.fn(),
    });
    tryResolvePhotoPromptRecoveryAfterPhotoWrite({
      userId: "user-1",
      photos: ["user-1/avatar/fresh.webp"],
    });
    expect(getPairUpPhotoPromptState().recoveryResolved).toBe(true);
    closePairUpPhotoPrompt();
    expect(isPairUpPhotoPromptOpen()).toBe(false);

    openPairUpPhotoPrompt({
      intentKey: "join:post-a",
      profileId: "profile-1",
      userId: "user-1",
      photos: ["user-1/avatar/forged.webp"],
      mode: "required",
      recovery: true,
      onContinue: vi.fn(),
    });
    expect(getPairUpPhotoPromptState().recoveryResolved).toBe(false);
    expect(continuePairUpPhotoPrompt()).toBe(false);
  });

  it("overlay contract: refused continue must not be followed by close", () => {
    const onContinue = vi.fn();
    const onDismiss = vi.fn();
    openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      photos: [
        "https://lh3.googleusercontent.com/a/ACg8ocLTEVzPatQHyV5iqBlSWqzaN4K4fe2e2ukjzH5Os6MBQlfYZA=s96-c",
      ],
      mode: "required",
      onContinue,
      onDismiss,
    });
    const authorized = continuePairUpPhotoPrompt();
    expect(authorized).toBe(false);
    // Mimic fixed overlay: only close when authorized
    if (authorized) {
      closePairUpPhotoPrompt();
    }
    expect(isPairUpPhotoPromptOpen()).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("required mode dismiss keeps pending context without executing continue", () => {
    const onContinue = vi.fn();
    const onDismiss = vi.fn();
    openPairUpPhotoPrompt({
      ...BASE_JOIN_ARGS,
      mode: "required",
      onContinue,
      onDismiss,
    });
    closePairUpPhotoPrompt();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("continue callback cannot execute twice", () => {
    const onContinue = vi.fn();
    openPairUpPhotoPrompt({ ...BASE_JOIN_ARGS, onContinue });
    continuePairUpPhotoPrompt();
    continuePairUpPhotoPrompt();
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
