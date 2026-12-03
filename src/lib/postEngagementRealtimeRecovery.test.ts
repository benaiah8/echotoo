import { describe, expect, it } from "vitest";
import {
  createEngagementRecoveryState,
  reduceEngagementRecovery,
  type EngagementRecoveryState,
} from "./postEngagementRealtimeRecovery";

function status(state: EngagementRecoveryState, name: string) {
  return reduceEngagementRecovery(state, { type: "status", status: name });
}

describe("post engagement realtime recovery", () => {
  it("treats the first join failure as a token recovery, not a new channel", () => {
    const first = status(createEngagementRecoveryState(), "CHANNEL_ERROR");
    expect(first.setAuth).toBe(true);
    expect(first.replace).toBe(false);
    expect(first.reconcile).toBe(false);
    expect(first.state.gap).toBe(true);
    expect(first.state.replacements).toBe(0);
  });

  it("reconciles once when the same channel subscribes again", () => {
    const failed = status(createEngagementRecoveryState(), "TIMED_OUT");
    const back = status(failed.state, "SUBSCRIBED");
    const again = status(back.state, "SUBSCRIBED");
    expect(back.reconcile).toBe(true);
    expect(back.replace).toBe(false);
    expect(back.state.gap).toBe(false);
    expect(again.reconcile).toBe(false);
  });

  it("replaces once after recovery fails, then ignores repeated errors", () => {
    const first = status(createEngagementRecoveryState(), "CHANNEL_ERROR");
    const second = status(first.state, "CLOSED");
    const third = status(second.state, "CHANNEL_ERROR");
    const fourth = status(third.state, "TIMED_OUT");
    expect(second.replace).toBe(true);
    expect(second.state.replacements).toBe(1);
    expect(third.replace).toBe(false);
    expect(third.setAuth).toBe(false);
    expect(fourth.replace).toBe(false);
    expect(fourth.state.replacements).toBe(1);
  });

  it("resets the replacement budget after a successful subscribe", () => {
    const failed = status(
      status(createEngagementRecoveryState(), "CHANNEL_ERROR").state,
      "CHANNEL_ERROR"
    );
    const recovered = status(failed.state, "SUBSCRIBED");
    const next = status(recovered.state, "CHANNEL_ERROR");
    expect(recovered.state.replacements).toBe(0);
    expect(next.setAuth).toBe(true);
    expect(next.replace).toBe(false);
  });

  it("reconciles a gap once on foreground and not on the next focus", () => {
    const failed = status(createEngagementRecoveryState(), "CHANNEL_ERROR");
    const shown = reduceEngagementRecovery(failed.state, { type: "foreground" });
    const shownAgain = reduceEngagementRecovery(shown.state, {
      type: "foreground",
    });
    expect(shown.reconcile).toBe(true);
    expect(shown.replace).toBe(false);
    expect(shownAgain.reconcile).toBe(false);
  });

  it("does not reconcile while a reconcile is already queued", () => {
    const failed = status(createEngagementRecoveryState(), "CHANNEL_ERROR");
    const shown = reduceEngagementRecovery(failed.state, { type: "foreground" });
    const subscribed = status(shown.state, "SUBSCRIBED");
    const finished = reduceEngagementRecovery(subscribed.state, {
      type: "reconcile-finished",
    });
    expect(subscribed.reconcile).toBe(false);
    expect(finished.state.reconcileQueued).toBe(false);
    expect(finished.reconcile).toBe(false);
  });
});
