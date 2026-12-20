/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import {
  attachTabHostPointerListeners,
  createTabHostPointerSession,
} from "./tabHostPointers";
import {
  __resetTabSlideSessionForTests,
  cancelTabGesture,
  getTabGestureProgress,
  getTabSlide,
  registerTabGesturePainter,
} from "./tabSlideSession";

afterEach(() => {
  __resetTabSlideSessionForTests();
  registerTabGesturePainter(null);
  document.body.innerHTML = "";
});

function pointer(type: string, x: number, y = 40, pointerId = 1): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId,
    button: 0,
    isPrimary: true,
  });
}

function mountSession(options?: {
  covered?: boolean;
  userId?: string | null;
}) {
  const host = document.createElement("div");
  const surface = document.createElement("div");
  const rail = document.createElement("div");
  rail.setAttribute("data-horizontal-gesture", "true");
  host.appendChild(surface);
  host.appendChild(rail);
  document.body.appendChild(host);
  Object.defineProperty(host, "clientWidth", { value: 400 });
  const releases: boolean[] = [];
  const paints: number[] = [];
  registerTabGesturePainter((progress) => {
    paints.push(progress);
  });
  const session = createTabHostPointerSession({
    getActiveTab: () => "home",
    isCovered: () => options?.covered === true,
    getUserId: () => (options?.userId === undefined ? "user-1" : options.userId),
    measureWidth: () => 400,
    pathFor: (tab) => `/${tab}`,
    onRelease: (id, complete) => {
      releases.push(complete);
      if (!complete) cancelTabGesture(id);
    },
  });
  const stop = attachTabHostPointerListeners(host, session);
  return { host, surface, rail, session, releases, paints, stop };
}

describe("tab host pointer ownership", () => {
  it("does not commit a claimed swipe after pointercancel", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    expect(getTabSlide()?.phase).toBe("drag");
    surface.dispatchEvent(pointer("pointercancel", 40));
    expect(releases).toEqual([false]);
    expect(getTabSlide()).toBeNull();
    stop();
  });

  it("clears gesture paint when a claimed swipe is cancelled", () => {
    const { surface, paints, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    expect(getTabGestureProgress()).toBeGreaterThan(0);
    surface.dispatchEvent(pointer("pointercancel", 80));
    expect(getTabSlide()).toBeNull();
    expect(getTabGestureProgress()).toBe(0);
    expect(paints.some((progress) => progress > 0)).toBe(true);
    stop();
  });

  it("treats repeated cancellation as a no-op", () => {
    const { surface, session, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    surface.dispatchEvent(pointer("pointercancel", 80));
    surface.dispatchEvent(pointer("pointercancel", 80));
    session.cancel();
    session.cancel();
    expect(releases).toEqual([false]);
    expect(getTabSlide()).toBeNull();
    stop();
  });

  it("abandons a claimed swipe when pointer capture is lost", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    surface.dispatchEvent(pointer("lostpointercapture", 80));
    expect(releases).toEqual([false]);
    expect(getTabSlide()).toBeNull();
    stop();
  });

  it("does not process pointerup after the same pointer was cancelled", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointercancel", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    expect(releases).toEqual([false]);
    stop();
  });

  it("yields a vertical gesture without claiming a tab swipe", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200, 40));
    surface.dispatchEvent(pointer("pointermove", 204, 80));
    surface.dispatchEvent(pointer("pointerup", 204, 120));
    expect(getTabSlide()).toBeNull();
    expect(releases).toEqual([]);
    stop();
  });

  it("commits an intentional horizontal swipe", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    expect(releases).toEqual([true]);
    expect(getTabSlide()?.phase).toBe("drag");
    stop();
  });

  it("snaps back when a horizontal swipe is too short", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 184));
    surface.dispatchEvent(pointer("pointerup", 184));
    expect(releases).toEqual([false]);
    expect(getTabSlide()).toBeNull();
    stop();
  });

  it("suppresses only the accidental click from a completed swipe", () => {
    const { surface, stop } = mountSession();
    let hits = 0;
    surface.addEventListener("click", () => {
      hits += 1;
    });
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    surface.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(hits).toBe(0);
    stop();
  });

  it("accepts an independent tap immediately after a swipe", () => {
    const { surface, stop } = mountSession();
    let hits = 0;
    surface.addEventListener("click", () => {
      hits += 1;
    });
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    cancelTabGesture(getTabSlide()!.id);
    surface.dispatchEvent(pointer("pointerdown", 210));
    surface.dispatchEvent(pointer("pointerup", 210));
    surface.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(hits).toBe(1);
    stop();
  });

  it("does not suppress the next tap after a cancelled swipe", () => {
    const { surface, stop } = mountSession();
    let hits = 0;
    surface.addEventListener("click", () => {
      hits += 1;
    });
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    surface.dispatchEvent(pointer("pointercancel", 80));
    surface.dispatchEvent(pointer("pointerdown", 210));
    surface.dispatchEvent(pointer("pointerup", 210));
    surface.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    expect(hits).toBe(1);
    stop();
  });

  it("leaves a horizontal rail gesture with the rail", () => {
    const { rail, releases, stop } = mountSession();
    rail.dispatchEvent(pointer("pointerdown", 200));
    rail.dispatchEvent(pointer("pointermove", 40));
    rail.dispatchEvent(pointer("pointerup", 40));
    expect(getTabSlide()).toBeNull();
    expect(releases).toEqual([]);
    stop();
  });

  it("does not start a tab swipe while an overlay covers the tabs", () => {
    const { surface, releases, stop } = mountSession({ covered: true });
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    expect(getTabSlide()).toBeNull();
    expect(releases).toEqual([]);
    stop();
  });
});
