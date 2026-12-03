/**
 * BottomTab nav transition paint-ack + failsafe contracts.
 */
import { describe, expect, it, vi } from "vitest";
import {
  BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS,
  scheduleBottomTabNavPaintAck,
} from "./bottomTabNavTransition";

describe("bottomTabNavTransition", () => {
  it("exports a bounded failsafe window", () => {
    expect(BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS).toBeGreaterThanOrEqual(800);
    expect(BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS).toBeLessThanOrEqual(2000);
  });

  it("acks after two animation frames", () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi.fn((cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    const caf = vi.fn();
    const onAck = vi.fn();

    scheduleBottomTabNavPaintAck(onAck, { raf, caf });
    expect(onAck).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);

    frames[0](0);
    expect(onAck).not.toHaveBeenCalled();
    expect(frames).toHaveLength(2);

    frames[1](16);
    expect(onAck).toHaveBeenCalledTimes(1);
  });

  it("cancel prevents a late ack", () => {
    const frames: FrameRequestCallback[] = [];
    const ids: number[] = [];
    const raf = vi.fn((cb: FrameRequestCallback) => {
      frames.push(cb);
      const id = frames.length;
      ids.push(id);
      return id;
    });
    const caf = vi.fn();
    const onAck = vi.fn();

    const cancel = scheduleBottomTabNavPaintAck(onAck, { raf, caf });
    cancel();
    expect(caf).toHaveBeenCalledWith(1);

    // Even if a queued frame somehow runs, cancel should have dropped the chain.
    frames[0]?.(0);
    // Second raf was never scheduled after cancel of outer only —
    // if outer already ran before cancel, cancel clears inner too.
    expect(onAck).not.toHaveBeenCalled();
  });
});
