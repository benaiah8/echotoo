import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { PairUpCandidate } from "./types";

const connectDiscoverPairUp = vi.fn();
const openRequiredPhotoParticipationPrompt = vi.fn();
const resolveRequiredPhotoParticipation = vi.fn();
const getProfileByUserId = vi.fn();
const getCachedViewerProfileForPhotoPrompt = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("../../api/services/pairUp", () => ({
  connectDiscoverPairUp: (...args: unknown[]) =>
    connectDiscoverPairUp(...args),
}));

vi.mock("../../api/services/follows", () => ({
  getProfileByUserId: (...args: unknown[]) => getProfileByUserId(...args),
}));

vi.mock("../peoplePhotoPromptPolicy", () => ({
  resolveRequiredPhotoParticipation: (...args: unknown[]) =>
    resolveRequiredPhotoParticipation(...args),
  openRequiredPhotoParticipationPrompt: (...args: unknown[]) =>
    openRequiredPhotoParticipationPrompt(...args),
}));

vi.mock("../resolveViewerProfileForPhotoPrompt", () => ({
  getCachedViewerProfileForPhotoPrompt: (...args: unknown[]) =>
    getCachedViewerProfileForPhotoPrompt(...args),
}));

vi.mock("react-hot-toast", () => ({
  default: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

import { runMinePairUpConnect } from "./runMinePairUpConnect";

function target(
  overrides: Partial<PairUpCandidate> = {}
): PairUpCandidate {
  return {
    opportunity_id: "opp-1",
    source_post_id: "post-1",
    creator_id: "11111111-1111-1111-1111-111111111111",
    profile_id: "22222222-2222-2222-2222-222222222222",
    username: "alice",
    display_name: "Alice",
    avatar_url: null,
    profile_photos: [],
    echo_preset: null,
    bio: null,
    description: null,
    discoverable_until: "2026-12-01T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
    expressed_by_me: false,
    source_caption: null,
    source_type: null,
    source_created_at: null,
    source_selected_dates: null,
    source_is_recurring: null,
    source_recurrence_days: null,
    ...overrides,
  };
}

function hostBase(overrides: Record<string, unknown> = {}) {
  return {
    shouldAbortBeforeStart: () => false,
    isDevMock: () => false,
    ensureAuthed: () => true,
    authUserId: "user-1",
    express: vi.fn(async () => ({
      from_opportunity_id: "from",
      to_opportunity_id: "opp-1",
      matched: false,
    })),
    applyUnmatchedRemoval: vi.fn(),
    applyMatchedAndComplete: vi.fn(),
    setPinned: vi.fn(),
    setPhaseExpressing: vi.fn(),
    setPhaseIdle: vi.fn(),
    beginFlight: vi.fn(),
    endFlight: vi.fn(),
    ...overrides,
  };
}

describe("runMinePairUpConnect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "allow" });
    openRequiredPhotoParticipationPrompt.mockReturnValue(true);
    getProfileByUserId.mockResolvedValue(null);
    getCachedViewerProfileForPhotoPrompt.mockReturnValue({
      profileId: "p1",
      userId: "user-1",
      photos: [],
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("my_plans uses express, not connect_profile_pair_up", async () => {
    const express = vi.fn(async () => ({
      from_opportunity_id: "from",
      to_opportunity_id: "opp-1",
      matched: false,
    }));
    const beginFlight = vi.fn();
    const endFlight = vi.fn();

    await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ express, beginFlight, endFlight }),
    });

    expect(express).toHaveBeenCalledTimes(1);
    expect(express).toHaveBeenCalledWith("opp-1");
    expect(connectDiscoverPairUp).not.toHaveBeenCalled();
    expect(beginFlight).toHaveBeenCalled();
    expect(endFlight).toHaveBeenCalled();
  });

  it("blocks zero-photo Duo participation before mutation", async () => {
    const express = vi.fn();
    const endFlight = vi.fn();
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: {
        profileId: "p1",
        userId: "user-1",
        photos: [],
      },
    });

    const status = await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ express, endFlight }),
    });

    expect(status).toBe("ignored");
    expect(openRequiredPhotoParticipationPrompt).toHaveBeenCalled();
    expect(openRequiredPhotoParticipationPrompt.mock.calls[0][0].intentKey).toBe(
      "connect:opp-1:my_plans"
    );
    expect(express).not.toHaveBeenCalled();
    expect(endFlight).not.toHaveBeenCalled();
  });

  it("required prompt continue is a noop — no auto-mutation", async () => {
    const express = vi.fn();
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: { profileId: "p1", userId: "user-1", photos: [] },
    });
    openRequiredPhotoParticipationPrompt.mockImplementation(() => true);

    await runMinePairUpConnect({
      target: target(),
      scope: "discover",
      host: hostBase({ express }),
    });

    expect(express).not.toHaveBeenCalled();
    expect(connectDiscoverPairUp).not.toHaveBeenCalled();
  });

  it("cancel/back releases flight lock via onDismiss", async () => {
    const endFlight = vi.fn();
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: { profileId: "p1", userId: "user-1", photos: [] },
    });
    let dismiss: (() => void) | undefined;
    openRequiredPhotoParticipationPrompt.mockImplementation(
      (args: { onDismiss?: () => void }) => {
        dismiss = args.onDismiss;
        return true;
      }
    );

    await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ endFlight, express: vi.fn() }),
    });

    expect(endFlight).not.toHaveBeenCalled();
    dismiss?.();
    expect(endFlight).toHaveBeenCalledTimes(1);
  });

  it("unknown eligibility does not authorize mutation", async () => {
    const express = vi.fn();
    const endFlight = vi.fn();
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "unknown" });

    const status = await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ express, endFlight }),
    });

    expect(status).toBe("aborted");
    expect(express).not.toHaveBeenCalled();
    expect(getProfileByUserId).toHaveBeenCalledWith("user-1");
    expect(toastError).toHaveBeenCalled();
    expect(endFlight).toHaveBeenCalled();
  });

  it("eligible Duo participation works normally", async () => {
    const express = vi.fn(async () => ({
      from_opportunity_id: "from",
      to_opportunity_id: "opp-1",
      matched: false,
    }));
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "allow" });

    await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ express }),
    });

    expect(express).toHaveBeenCalledTimes(1);
    expect(openRequiredPhotoParticipationPrompt).not.toHaveBeenCalled();
  });

  it("profile_photo_required does not retire the Duo card", async () => {
    const applyUnmatchedRemoval = vi.fn();
    const express = vi.fn(async () => {
      throw { message: "profile_photo_required", code: "profile_photo_required" };
    });
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "allow" });

    const status = await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ express, applyUnmatchedRemoval }),
    });

    expect(status).toBe("failed");
    expect(applyUnmatchedRemoval).not.toHaveBeenCalled();
    expect(openRequiredPhotoParticipationPrompt).toHaveBeenCalled();
    expect(openRequiredPhotoParticipationPrompt.mock.calls[0]?.[0]).toMatchObject(
      { recovery: true },
    );
    expect(toastError).not.toHaveBeenCalled();
  });

  it("confirms an unmatched Duo connect without confirming a match or a failure", async () => {
    const onDuoUnmatchedConfirmed = vi.fn();
    const express = vi.fn(async () => ({
      from_opportunity_id: "from",
      to_opportunity_id: "opp-1",
      matched: false,
    }));
    await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ express, onDuoUnmatchedConfirmed }),
    });
    expect(onDuoUnmatchedConfirmed).toHaveBeenCalledTimes(1);
    expect(onDuoUnmatchedConfirmed).toHaveBeenCalledWith("opp-1");

    onDuoUnmatchedConfirmed.mockClear();
    const matchedExpress = vi.fn(async () => ({
      from_opportunity_id: "from",
      to_opportunity_id: "opp-1",
      matched: true,
    }));
    await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({
        express: matchedExpress,
        onDuoUnmatchedConfirmed,
        applyMatchedAndComplete: vi.fn(async () => {}),
      }),
    });
    expect(onDuoUnmatchedConfirmed).not.toHaveBeenCalled();
  });

  it("removes a Duo candidate when express reports it is no longer eligible", async () => {
    const express = vi.fn(async () => {
      throw new Error("Target is not an active Pair Up");
    });
    const applyUnmatchedRemoval = vi.fn();

    const status = await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({ express, applyUnmatchedRemoval }),
    });

    expect(status).toBe("failed");
    expect(applyUnmatchedRemoval).toHaveBeenCalledWith("opp-1");
  });

  it("matched path runs applyMatchedAndComplete", async () => {
    const express = vi.fn(async () => ({
      from_opportunity_id: "from",
      to_opportunity_id: "opp-1",
      matched: true,
    }));
    const applyMatchedAndComplete = vi.fn(async () => {});
    const applyUnmatchedRemoval = vi.fn();

    await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({
        express,
        applyUnmatchedRemoval,
        applyMatchedAndComplete,
      }),
    });

    expect(applyMatchedAndComplete).toHaveBeenCalledWith("opp-1");
    expect(applyUnmatchedRemoval).not.toHaveBeenCalled();
  });

  it("aborts when shouldAbortBeforeStart is true (no duplicate mutation)", async () => {
    const express = vi.fn();
    await runMinePairUpConnect({
      target: target(),
      scope: "my_plans",
      host: hostBase({
        shouldAbortBeforeStart: () => true,
        express,
      }),
    });
    expect(express).not.toHaveBeenCalled();
  });

  it("discover unmatched connect keeps the card and does not leave the pool", async () => {
    connectDiscoverPairUp.mockResolvedValue({
      opportunity: { id: "mine", source_post_id: "post-1" },
      from_opportunity_id: "mine",
      to_opportunity_id: "opp-1",
      matched: false,
    });
    const applyUnmatchedRemoval = vi.fn();
    const onDiscoverHeartExpressed = vi.fn();

    await runMinePairUpConnect({
      target: target(),
      scope: "discover",
      heartAlreadyPending: true,
      host: hostBase({
        applyUnmatchedRemoval,
        onDiscoverHeartExpressed,
      }),
    });

    expect(connectDiscoverPairUp).toHaveBeenCalledWith("opp-1");
    expect(applyUnmatchedRemoval).not.toHaveBeenCalled();
    expect(onDiscoverHeartExpressed).toHaveBeenCalledWith("opp-1", true);
    expect(toastSuccess).toHaveBeenCalled();
  });

  it("discover matched connect still removes the candidate", async () => {
    connectDiscoverPairUp.mockResolvedValue({
      opportunity: { id: "mine", source_post_id: "post-1" },
      from_opportunity_id: "mine",
      to_opportunity_id: "opp-1",
      matched: true,
    });
    const applyMatchedAndComplete = vi.fn(async () => {});
    const applyUnmatchedRemoval = vi.fn();

    await runMinePairUpConnect({
      target: target(),
      scope: "discover",
      host: hostBase({
        applyUnmatchedRemoval,
        applyMatchedAndComplete,
      }),
    });

    expect(applyMatchedAndComplete).toHaveBeenCalledWith("opp-1");
    expect(applyUnmatchedRemoval).not.toHaveBeenCalled();
  });
});
