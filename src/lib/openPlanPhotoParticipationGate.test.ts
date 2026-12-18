import { beforeEach, describe, expect, it, vi } from "vitest";

type PhotoDecision =
  | { status: "allow" }
  | { status: "unknown" }
  | {
      status: "require_photo";
      profile: { profileId: string; userId: string; photos: string[] };
    };

const resolveRequiredPhotoParticipation = vi.fn(
  (_userId: string): PhotoDecision => ({ status: "allow" }),
);
const openRequiredPhotoParticipationPrompt = vi.fn(
  (_args: { intentKey: string; profile: unknown; onDismiss?: () => void }) =>
    true,
);
const getProfileByUserId = vi.fn(async (_userId: string) => null);
const getCachedViewerProfileForPhotoPrompt = vi.fn((_userId: string) => null as
  | { profileId: string; userId: string; photos: string[] }
  | null);
const toastError = vi.fn((..._args: unknown[]) => undefined);

vi.mock("./peoplePhotoPromptPolicy", () => ({
  resolveRequiredPhotoParticipation: (userId: string) =>
    resolveRequiredPhotoParticipation(userId),
  openRequiredPhotoParticipationPrompt: (args: {
    intentKey: string;
    profile: unknown;
    onDismiss?: () => void;
  }) => openRequiredPhotoParticipationPrompt(args),
}));

vi.mock("../api/services/follows", () => ({
  getProfileByUserId: (userId: string) => getProfileByUserId(userId),
}));

vi.mock("./resolveViewerProfileForPhotoPrompt", () => ({
  getCachedViewerProfileForPhotoPrompt: (userId: string) =>
    getCachedViewerProfileForPhotoPrompt(userId),
}));

vi.mock("react-hot-toast", () => ({
  default: {
    error: (...args: unknown[]) => toastError(...args),
  },
}));

import {
  authorizeOpenPlanPhotoParticipation,
  ensureOpenPlanPhotoParticipation,
  recoverOpenPlanPhotoRequiredError,
} from "./openPlanPhotoParticipationGate";
import { isPeopleConnectProfilePhotoRequiredError } from "./people/peopleConnectHardening";

describe("openPlanPhotoParticipationGate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "allow" });
    openRequiredPhotoParticipationPrompt.mockReturnValue(true);
    getCachedViewerProfileForPhotoPrompt.mockReturnValue({
      profileId: "p1",
      userId: "u1",
      photos: [],
    });
  });

  it("eligible authorize + ensure allow proceed", () => {
    expect(authorizeOpenPlanPhotoParticipation("u1")).toBe(true);
    expect(
      ensureOpenPlanPhotoParticipation({
        userId: "u1",
        intentKey: "open-plan-create:post-1",
      }),
    ).toBe(true);
    expect(openRequiredPhotoParticipationPrompt).not.toHaveBeenCalled();
  });

  it("zero-photo blocks and opens required prompt once (no auto-mutation)", () => {
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: { profileId: "p1", userId: "u1", photos: [] },
    });
    expect(
      ensureOpenPlanPhotoParticipation({
        userId: "u1",
        intentKey: "open-plan-request:opp-1",
      }),
    ).toBe(false);
    expect(openRequiredPhotoParticipationPrompt).toHaveBeenCalledTimes(1);
    expect(
      openRequiredPhotoParticipationPrompt.mock.calls[0]?.[0]?.intentKey,
    ).toBe("open-plan-request:opp-1");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("unknown eligibility does not authorize and warms cache", () => {
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "unknown" });
    expect(
      ensureOpenPlanPhotoParticipation({
        userId: "u1",
        intentKey: "open-plan-create:post-1",
      }),
    ).toBe(false);
    expect(openRequiredPhotoParticipationPrompt).not.toHaveBeenCalled();
    expect(getProfileByUserId).toHaveBeenCalledWith("u1");
    expect(toastError).toHaveBeenCalled();
  });

  it("Google/Echo-only remain ineligible via require_photo decision", () => {
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: {
        profileId: "p1",
        userId: "u1",
        photos: ["https://lh3.googleusercontent.com/a/x"],
      },
    });
    expect(authorizeOpenPlanPhotoParticipation("u1")).toBe(false);
  });

  it("recoverOpenPlanPhotoRequiredError opens recovery without stale semantics", () => {
    const handled = recoverOpenPlanPhotoRequiredError(
      { message: "profile_photo_required", code: "profile_photo_required" },
      { userId: "u1", intentKey: "open-plan-request:opp-1" },
    );
    expect(handled).toBe(true);
    expect(openRequiredPhotoParticipationPrompt).toHaveBeenCalled();
    expect(openRequiredPhotoParticipationPrompt.mock.calls[0]?.[0]).toMatchObject(
      {
        intentKey: "open-plan-request:opp-1",
        recovery: true,
      },
    );
  });

  it("profile_photo_required uses shared classifier (not stale)", () => {
    expect(
      isPeopleConnectProfilePhotoRequiredError({
        message: "profile_photo_required",
        code: "profile_photo_required",
      }),
    ).toBe(true);
    expect(
      isPeopleConnectProfilePhotoRequiredError(
        new Error("Source is not eligible"),
      ),
    ).toBe(false);
  });
});

describe("Open Plan C3 source wiring", () => {
  it("create and request paths use required gate", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = process.cwd();
    const create = readFileSync(
      join(root, "src/components/ui/OpenPlanActiveOverlay.tsx"),
      "utf8",
    );
    const deck = readFileSync(
      join(root, "src/pages/people/OpenPlanDeckBody.tsx"),
      "utf8",
    );
    const combined = readFileSync(
      join(root, "src/pages/people/PeopleDiscoverCombinedBody.tsx"),
      "utf8",
    );
    const today = readFileSync(
      join(root, "src/pages/people/PeopleDiscoverTodayBody.tsx"),
      "utf8",
    );
    const service = readFileSync(
      join(root, "src/api/services/openPlans.ts"),
      "utf8",
    );
    const composer = readFileSync(
      join(root, "src/components/people/OpenPlanRequestNoteComposer.tsx"),
      "utf8",
    );

    for (const src of [create, deck, combined, today]) {
      expect(src).toContain("ensureOpenPlanPhotoParticipation");
      expect(src).not.toContain("resolvePhotoPromptOffer");
    }
    expect(create).toContain("recoverOpenPlanPhotoRequiredError");
    expect(deck).toContain("recoverOpenPlanPhotoRequiredError");
    expect(combined).toContain("recoverOpenPlanPhotoRequiredError");
    expect(today).toContain("recoverOpenPlanPhotoRequiredError");
    expect(service).toContain("classifyOpenPlanMutationError");
    expect(service).toContain("isPeopleConnectProfilePhotoRequiredError");
    expect(composer).toContain("status: \"error\"; note: string; error: unknown");
    /* No auto-create on continue. */
    expect(create).not.toMatch(
      /onContinue:\s*\(\)\s*=>\s*\{\s*void handleCreate/,
    );
    /* Heart / I'm down gated before composer. */
    expect(deck).toMatch(
      /handleImDown[\s\S]*?ensureOpenPlanPhotoParticipation[\s\S]*?openRequestComposer/,
    );
    expect(deck).toMatch(
      /handlePlansHeart[\s\S]*?ensureOpenPlanPhotoParticipation[\s\S]*?openRequestComposer/,
    );
    /* Duo / Group Up handlers untouched by this gate name. */
    const duo = readFileSync(
      join(root, "src/hooks/useDuoSocialAction.ts"),
      "utf8",
    );
    expect(duo).not.toContain("ensureOpenPlanPhotoParticipation");
    const groupDeck = readFileSync(
      join(root, "src/pages/people/GroupUpDeckBody.tsx"),
      "utf8",
    );
    expect(groupDeck).not.toContain("ensureOpenPlanPhotoParticipation");
  });
});
