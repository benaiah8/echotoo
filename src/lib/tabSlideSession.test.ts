import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetTabSlideSessionForTests,
  beginTabGesture,
  cancelTabGesture,
  clearTabGesture,
  clearTabSlideForAccountChange,
  commitTabGesture,
  getTabGestureProgress,
  getTabSlide,
  paintTabGesture,
  registerTabChromePainter,
  registerTabGesturePainter,
  registerTabSlideCommitter,
  settleTabGesture,
} from "./tabSlideSession";

afterEach(() => {
  __resetTabSlideSessionForTests();
});

describe("tab gesture session", () => {
  it("settles to the target on one paint when animation frames are unavailable", () => {
    const paint = vi.fn();
    const done = vi.fn();
    const raf = globalThis.requestAnimationFrame;
    // @ts-expect-error test the no-frame path
    delete globalThis.requestAnimationFrame;
    registerTabGesturePainter(paint);
    const started = beginTabGesture({
      from: "home",
      to: "people",
      path: "/people",
      sign: 1,
    });
    paintTabGesture(0.4, false);
    settleTabGesture(started.id, 1, done);
    globalThis.requestAnimationFrame = raf;
    expect(done).toHaveBeenCalledTimes(1);
    expect(getTabGestureProgress()).toBe(1);
    expect(paint).toHaveBeenLastCalledWith(1, false);
    expect(getTabSlide()?.phase).toBe("settle");
  });

  it("paints progress without asking the router to navigate", () => {
    const commit = vi.fn();
    const paint = vi.fn();
    registerTabSlideCommitter(commit);
    registerTabGesturePainter(paint);
    beginTabGesture({ from: "home", to: "people", path: "/people", sign: 1 });
    paintTabGesture(0.4, false);
    expect(paint).toHaveBeenCalledWith(0.4, false);
    expect(commit).not.toHaveBeenCalled();
    expect(getTabSlide()?.phase).toBe("drag");
  });

  it("paints the page and the tab indicator from the same progress", () => {
    const page = vi.fn();
    const chrome = vi.fn();
    registerTabGesturePainter(page);
    const stop = registerTabChromePainter(chrome);
    beginTabGesture({ from: "people", to: "home", path: "/app", sign: -1 });
    paintTabGesture(0.25, false);
    expect(page).toHaveBeenCalledWith(0.25, false);
    expect(chrome).toHaveBeenCalledWith(0.25, false);
    stop();
    paintTabGesture(0.5, false);
    expect(chrome).toHaveBeenCalledTimes(1);
  });

  it("commits a completed gesture once", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    const started = beginTabGesture({
      from: "people",
      to: "messages",
      path: "/messages",
      sign: 1,
    });
    commitTabGesture(started.id);
    commitTabGesture(started.id);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith("/messages");
    expect(getTabSlide()?.phase).toBe("commit");
  });

  it("ignores a stale completion after the gesture is replaced", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    const first = beginTabGesture({
      from: "home",
      to: "people",
      path: "/people",
      sign: 1,
    });
    cancelTabGesture(first.id);
    const second = beginTabGesture({
      from: "home",
      to: "people",
      path: "/people",
      sign: 1,
    });
    commitTabGesture(first.id);
    expect(commit).not.toHaveBeenCalled();
    expect(getTabSlide()?.id).toBe(second.id);
  });

  it("cancels without a route commit", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    const started = beginTabGesture({
      from: "messages",
      to: "people",
      path: "/people",
      sign: -1,
    });
    cancelTabGesture(started.id);
    expect(getTabSlide()).toBeNull();
    expect(commit).not.toHaveBeenCalled();
  });

  it("drops a previous account gesture before it can commit", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    const started = beginTabGesture({
      from: "home",
      to: "profile",
      path: "/u/me",
      sign: 1,
    });
    clearTabSlideForAccountChange();
    commitTabGesture(started.id);
    expect(commit).not.toHaveBeenCalled();
    expect(getTabSlide()).toBeNull();
  });

  it("clears only the current gesture", () => {
    const started = beginTabGesture({
      from: "home",
      to: "people",
      path: "/people",
      sign: 1,
    });
    clearTabGesture(started.id - 1);
    expect(getTabSlide()?.id).toBe(started.id);
    clearTabGesture(started.id);
    expect(getTabSlide()).toBeNull();
  });
});
