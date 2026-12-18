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
  authorizeGroupUpPhotoParticipation,
  ensureGroupUpPhotoParticipation,
  recoverGroupUpPhotoRequiredError,
} from "./groupUpPhotoParticipationGate";
import { isPeopleConnectProfilePhotoRequiredError } from "./people/peopleConnectHardening";

describe("groupUpPhotoParticipationGate", () => {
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
    expect(authorizeGroupUpPhotoParticipation("u1")).toBe(true);
    expect(
      ensureGroupUpPhotoParticipation({
        userId: "u1",
        intentKey: "group-up-create:post-1",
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
      ensureGroupUpPhotoParticipation({
        userId: "u1",
        intentKey: "group-up-request:opp-1",
      }),
    ).toBe(false);
    expect(openRequiredPhotoParticipationPrompt).toHaveBeenCalledTimes(1);
    expect(openRequiredPhotoParticipationPrompt.mock.calls[0]?.[0]?.intentKey).toBe(
      "group-up-request:opp-1",
    );
    expect(toastError).not.toHaveBeenCalled();
  });

  it("unknown eligibility does not authorize and warms cache", () => {
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "unknown" });
    expect(
      ensureGroupUpPhotoParticipation({
        userId: "u1",
        intentKey: "group-up-create:post-1",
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
    expect(authorizeGroupUpPhotoParticipation("u1")).toBe(false);
  });

  it("recoverGroupUpPhotoRequiredError opens recovery without stale semantics", () => {
    const handled = recoverGroupUpPhotoRequiredError(
      { message: "profile_photo_required", code: "profile_photo_required" },
      { userId: "u1", intentKey: "group-up-request:opp-1" },
    );
    expect(handled).toBe(true);
    expect(openRequiredPhotoParticipationPrompt).toHaveBeenCalled();
    expect(openRequiredPhotoParticipationPrompt.mock.calls[0]?.[0]).toMatchObject(
      {
        intentKey: "group-up-request:opp-1",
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

describe("Group Up C2 source wiring", () => {
  it("create and request paths use required gate, not soft reminder", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = process.cwd();
    const create = readFileSync(
      join(root, "src/components/ui/GroupUpActiveOverlay.tsx"),
      "utf8",
    );
    const deck = readFileSync(
      join(root, "src/pages/people/GroupUpDeckBody.tsx"),
      "utf8",
    );
    const source = readFileSync(
      join(root, "src/components/social/SourceGroupsOverlay.tsx"),
      "utf8",
    );
    const actions = readFileSync(
      join(root, "src/lib/sourceGroupRequestActions.ts"),
      "utf8",
    );
    const groupUpService = readFileSync(
      join(root, "src/api/services/groupUp.ts"),
      "utf8",
    );

    for (const src of [create, deck, source]) {
      expect(src).toContain("ensureGroupUpPhotoParticipation");
      expect(src).not.toContain("resolvePhotoPromptOffer");
      expect(src).not.toContain("isPeoplePhotoPromptBypassed");
    }
    expect(create).toContain("recoverGroupUpPhotoRequiredError");
    expect(deck).toContain("recoverGroupUpPhotoRequiredError");
    expect(actions).toContain("ensureGroupUpPhotoParticipation");
    expect(actions).toContain("recoverGroupUpPhotoRequiredError");
    expect(groupUpService).toContain(
      'return "photo_required"',
    );
    expect(groupUpService).toContain("isPeopleConnectProfilePhotoRequiredError");
    expect(create).not.toMatch(
      /onContinue:\s*\(\)\s*=>\s*\{\s*void proceedCreate/,
    );
    expect(deck).not.toMatch(
      /onContinue:\s*\(\)\s*=>\s*\{\s*openRequestComposer/,
    );
    /* Heart compose path also gated before composer. */
    const heartAt = deck.indexOf("const handleGroupsHeart");
    const heart = deck.slice(heartAt, deck.indexOf("return (", heartAt));
    expect(heart).toContain("ensureGroupUpPhotoParticipation");
    /* Deck photo_required does not remove candidate. */
    expect(deck).toContain('case "photo_required":');
    expect(deck).toMatch(
      /recoverGroupUpPhotoRequiredError[\s\S]*?return "error"/,
    );
  });
});
