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

vi.mock("../peoplePhotoPromptPolicy", () => ({
  resolveRequiredPhotoParticipation: (userId: string) =>
    resolveRequiredPhotoParticipation(userId),
}));

import {
  noteConfirmedDuoComment,
  recoverDuplicateDuoComment,
  reopenSentDuoComment,
} from "./duoCommentActions";
import {
  applyDuoCommentListFlags,
  duoCommentStateKey,
  getDuoCommentSnapshot,
  markDuoCommentPoolNotJoined,
  markDuoCommentSent,
  setDuoCommentViewerForTests,
} from "./duoCommentState";

const identity = {
  surface: "discover" as const,
  opportunityId: "opp-1",
  sourcePostId: "post-1",
  recipientUserId: "user-1",
  displayName: "Ada",
  identitySource: { display_name: "Ada" },
  caption: "Ridge",
  scheduleLabel: null,
  scheduleLabelKind: null,
  sourceType: "hangout" as const,
};

function key() {
  return duoCommentStateKey("viewer-1", "post-1", "user-1");
}

describe("comment-triggered pool join photo gate (C1.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setDuoCommentViewerForTests("viewer-1");
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "allow" });
  });

  it("eligible viewer: comment pool join runs once", async () => {
    const join = vi.fn().mockResolvedValue({ id: "pool" });
    const result = await noteConfirmedDuoComment({
      identity,
      body: "Hi",
      created: true,
      join,
    });
    expect(result).toBe("joined");
    expect(join).toHaveBeenCalledTimes(1);
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBe(true);
    expect(getDuoCommentSnapshot(key()).body).toBe("Hi");
  });

  it("ineligible viewer: comment succeeds, pool join is not called", async () => {
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: { profileId: "p1", userId: "viewer-1", photos: [] },
    });
    const join = vi.fn();
    const result = await noteConfirmedDuoComment({
      identity,
      body: "Hi",
      created: true,
      join,
    });
    expect(result).toBe("skipped");
    expect(join).not.toHaveBeenCalled();
    expect(getDuoCommentSnapshot(key()).body).toBe("Hi");
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBeNull();
  });

  it("unknown eligibility: no pool join or sticky not-joined", async () => {
    resolveRequiredPhotoParticipation.mockReturnValue({ status: "unknown" });
    const join = vi.fn();
    const result = await noteConfirmedDuoComment({
      identity,
      body: "Hi",
      created: true,
      join,
    });
    expect(result).toBe("skipped");
    expect(join).not.toHaveBeenCalled();
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBeNull();
  });

  it("already-in-pool viewer: no unnecessary join", async () => {
    applyDuoCommentListFlags({
      viewerId: "viewer-1",
      sourcePostId: "post-1",
      recipientUserId: "user-1",
      commented: true,
      viewerHasActivePairUp: true,
    });
    const join = vi.fn();
    const result = await noteConfirmedDuoComment({
      identity,
      body: "Hi",
      created: true,
      join,
    });
    expect(result).toBe("skipped");
    expect(join).not.toHaveBeenCalled();
    expect(resolveRequiredPhotoParticipation).not.toHaveBeenCalled();
  });

  it("policy skip does not sticky-retry on reopen", async () => {
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: { profileId: "p1", userId: "viewer-1", photos: [] },
    });
    const join = vi.fn();
    await noteConfirmedDuoComment({
      identity,
      body: "Hi",
      created: true,
      join,
    });
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBeNull();

    const opened = await reopenSentDuoComment({
      identity,
      lookup: vi.fn(),
      join,
    });
    expect(opened).toBe("opened");
    expect(join).not.toHaveBeenCalled();
    expect(resolveRequiredPhotoParticipation).toHaveBeenCalledTimes(1);
  });

  it("duplicate recovery follows the same photo gate", async () => {
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: { profileId: "p1", userId: "viewer-1", photos: [] },
    });
    applyDuoCommentListFlags({
      viewerId: "viewer-1",
      sourcePostId: "post-1",
      recipientUserId: "user-1",
      commented: true,
      viewerHasActivePairUp: false,
    });
    const join = vi.fn();
    const outcome = await recoverDuplicateDuoComment({
      identity,
      lookup: vi.fn().mockResolvedValue({
        ok: true,
        status: "sent",
        body: "Stored",
        messageId: "m1",
        conversationId: "c1",
        referenceId: "post-1",
      }),
      join,
    });
    expect(outcome).toBe("opened");
    expect(join).not.toHaveBeenCalled();
    expect(getDuoCommentSnapshot(key()).body).toBe("Stored");
    /* List flag false remains; policy skip must not claim joined. */
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBe(false);
  });

  it("backend profile_photo_required is a policy skip without sticky not-joined", async () => {
    const join = vi.fn().mockRejectedValue({
      message: "profile_photo_required",
      code: "profile_photo_required",
    });
    const result = await noteConfirmedDuoComment({
      identity,
      body: "Hi",
      created: true,
      join,
    });
    expect(result).toBe("skipped");
    expect(join).toHaveBeenCalledTimes(1);
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBeNull();

    const reopenJoin = vi.fn();
    await reopenSentDuoComment({
      identity,
      lookup: vi.fn(),
      join: reopenJoin,
    });
    expect(reopenJoin).not.toHaveBeenCalled();
  });

  it("genuine join failure still marks not-joined for recovery", async () => {
    const join = vi
      .fn()
      .mockRejectedValueOnce(new Error("Source is not eligible"))
      .mockResolvedValueOnce({ id: "pool" });
    const first = await noteConfirmedDuoComment({
      identity,
      body: "Hi",
      created: true,
      join,
    });
    expect(first).toBe("failed");
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBe(false);

    const opened = await reopenSentDuoComment({
      identity,
      lookup: vi.fn(),
      join,
    });
    expect(opened).toBe("opened");
    expect(join).toHaveBeenCalledTimes(2);
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBe(true);
  });

  it("policy-skipped reopen does not join even when sticky not-joined was set earlier", async () => {
    markDuoCommentSent(key(), "Prior");
    markDuoCommentPoolNotJoined(key());
    resolveRequiredPhotoParticipation.mockReturnValue({
      status: "require_photo",
      profile: { profileId: "p1", userId: "viewer-1", photos: [] },
    });
    const join = vi.fn();
    await reopenSentDuoComment({
      identity,
      lookup: vi.fn(),
      join,
    });
    expect(join).not.toHaveBeenCalled();
    expect(getDuoCommentSnapshot(key()).viewerHasActivePairUp).toBe(false);
  });
});
