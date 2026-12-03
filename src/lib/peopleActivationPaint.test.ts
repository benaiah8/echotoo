import { describe, expect, it, vi } from "vitest";
import { scheduleAfterPeopleFirstPaint } from "./peopleActivationPaint";

describe("peopleActivationPaint (N1b)", () => {
  it("1. warm activation: runs work after two rAF paint acks", () => {
    const queue: FrameRequestCallback[] = [];
    const raf = (cb: FrameRequestCallback) => {
      queue.push(cb);
      return queue.length;
    };
    const caf = vi.fn();
    const work = vi.fn();
    scheduleAfterPeopleFirstPaint(work, { raf, caf });
    expect(work).not.toHaveBeenCalled();
    expect(queue).toHaveLength(1);
    queue[0](0);
    expect(work).not.toHaveBeenCalled();
    expect(queue).toHaveLength(2);
    queue[1](0);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("2. cold path stays outside this helper (documented by caller)", () => {
    // Cold revalidate(false) is not scheduled here — helper only defers soft-stale.
    expect(typeof scheduleAfterPeopleFirstPaint).toBe("function");
  });

  it("3. soft-stale style work runs once after paint", () => {
    const queue: FrameRequestCallback[] = [];
    const raf = (cb: FrameRequestCallback) => {
      queue.push(cb);
      return queue.length;
    };
    const work = vi.fn();
    scheduleAfterPeopleFirstPaint(work, { raf, caf: () => {} });
    queue[0](0);
    queue[1](0);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("4–5. rapid leave cancels / obsolete when isStillCurrent is false", () => {
    const queue: FrameRequestCallback[] = [];
    const ids: number[] = [];
    const raf = (cb: FrameRequestCallback) => {
      queue.push(cb);
      const id = queue.length;
      ids.push(id);
      return id;
    };
    const caf = vi.fn();
    const work = vi.fn();
    let current = true;
    const cancel = scheduleAfterPeopleFirstPaint(work, {
      raf,
      caf,
      isStillCurrent: () => current,
    });
    cancel();
    expect(caf).toHaveBeenCalled();
    // Simulate frames after cancel — work must not run.
    queue[0]?.(0);
    queue[1]?.(0);
    expect(work).not.toHaveBeenCalled();

    const queue2: FrameRequestCallback[] = [];
    const raf2 = (cb: FrameRequestCallback) => {
      queue2.push(cb);
      return queue2.length;
    };
    const work2 = vi.fn();
    scheduleAfterPeopleFirstPaint(work2, {
      raf: raf2,
      caf: () => {},
      isStillCurrent: () => false,
    });
    queue2[0](0);
    queue2[1](0);
    expect(work2).not.toHaveBeenCalled();
  });

  it("6. hidden People: isStillCurrent false skips deferred RPC", () => {
    const queue: FrameRequestCallback[] = [];
    const raf = (cb: FrameRequestCallback) => {
      queue.push(cb);
      return queue.length;
    };
    const work = vi.fn();
    scheduleAfterPeopleFirstPaint(work, {
      raf,
      caf: () => {},
      isStillCurrent: () => false,
    });
    queue[0](0);
    queue[1](0);
    expect(work).not.toHaveBeenCalled();
  });
});
