/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import {
  attachTabHostPointerListeners,
  createTabHostPointerSession,
} from "./tabHostPointers";
import { tabSwipeScrollerTouchAction } from "./tabSwipe";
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

function installCapture(host: HTMLElement) {
  let captured: number | null = null;
  host.setPointerCapture = (pointerId: number) => {
    captured = pointerId;
    host.dispatchEvent(pointer("gotpointercapture", 80, 40, pointerId));
  };
  host.releasePointerCapture = (pointerId: number) => {
    if (captured !== pointerId) return;
    captured = null;
    host.dispatchEvent(pointer("lostpointercapture", 40, 40, pointerId));
  };
  host.hasPointerCapture = (pointerId: number) => captured === pointerId;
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
    const { host, surface, releases, stop } = mountSession();
    installCapture(host);
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    host.releasePointerCapture(1);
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

  it("commits after pointerup even when capture release follows", () => {
    const { host, surface, releases, stop } = mountSession();
    installCapture(host);
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    surface.dispatchEvent(pointer("lostpointercapture", 40));
    expect(releases).toEqual([true]);
    stop();
  });

  it("keeps a claimed swipe alive when capture moves from the pane to the host", () => {
    const { host, surface, releases, stop } = mountSession();
    installCapture(host);
    let paneCaptured: number | null = 1;
    surface.hasPointerCapture = (pointerId: number) => paneCaptured === pointerId;
    surface.releasePointerCapture = (pointerId: number) => {
      if (paneCaptured !== pointerId) return;
      paneCaptured = null;
      surface.dispatchEvent(pointer("lostpointercapture", 80, 40, pointerId));
    };
    const originalSet = host.setPointerCapture.bind(host);
    host.setPointerCapture = (pointerId: number) => {
      surface.releasePointerCapture(pointerId);
      originalSet(pointerId);
    };
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    expect(getTabSlide()?.phase).toBe("drag");
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    expect(releases).toEqual([true]);
    stop();
  });

  it("does not snap back when pane capture transfers to the host", () => {
    const { host, surface, releases, stop } = mountSession();
    installCapture(host);
    let paneCaptured: number | null = 1;
    surface.hasPointerCapture = (pointerId: number) => paneCaptured === pointerId;
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 80));
    paneCaptured = null;
    surface.dispatchEvent(pointer("lostpointercapture", 80));
    expect(getTabSlide()?.phase).toBe("drag");
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    expect(releases).toEqual([true]);
    stop();
  });

  it("cancels an unfinished swipe when the host loses capture before pointerup", () => {
    const { host, surface, releases, stop } = mountSession();
    installCapture(host);
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    host.releasePointerCapture(1);
    surface.dispatchEvent(pointer("pointerup", 40));
    expect(releases).toEqual([false]);
    expect(getTabSlide()).toBeNull();
    stop();
  });

  it("does not emit a second outcome when pointerup is followed by capture loss", () => {
    const { host, surface, releases, stop } = mountSession();
    installCapture(host);
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    host.dispatchEvent(pointer("lostpointercapture", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    expect(releases).toEqual([true]);
    stop();
  });

  it("commits a fast flick that stays above the flick floor", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 160));
    surface.dispatchEvent(pointer("pointerup", 160));
    expect(releases).toEqual([true]);
    stop();
  });

  it("snaps back when the finger reverses to the origin", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointermove", 200));
    surface.dispatchEvent(pointer("pointerup", 200));
    expect(releases).toEqual([false]);
    expect(getTabSlide()).toBeNull();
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

  it("reads pan-y from the nearest scrolling pane", () => {
    const pane = document.createElement("div");
    const card = document.createElement("div");
    pane.style.overflowY = "auto";
    pane.style.touchAction = "pan-y";
    pane.appendChild(card);
    document.body.appendChild(pane);
    expect(tabSwipeScrollerTouchAction(card)).toBe("pan-y");
    pane.remove();
  });

  it("reads the nested People list as the gesture-start scroller", () => {
    const pane = document.createElement("div");
    const list = document.createElement("div");
    const card = document.createElement("div");
    pane.style.overflowY = "auto";
    pane.style.touchAction = "pan-y";
    list.style.overflowY = "auto";
    list.style.touchAction = "pan-y";
    list.setAttribute("data-people-feed-list", "true");
    list.appendChild(card);
    pane.appendChild(list);
    document.body.appendChild(pane);
    expect(tabSwipeScrollerTouchAction(card)).toBe("pan-y");
    pane.remove();
  });

  it("does not claim a diagonal move that stays vertical", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 200, 40));
    surface.dispatchEvent(pointer("pointermove", 214, 70));
    surface.dispatchEvent(pointer("pointerup", 214, 90));
    expect(getTabSlide()).toBeNull();
    expect(releases).toEqual([]);
    stop();
  });

  it("ignores a non-primary pointer", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 40,
        pointerId: 2,
        button: 0,
        isPrimary: false,
      }),
    );
    surface.dispatchEvent(pointer("pointermove", 40, 40, 2));
    surface.dispatchEvent(pointer("pointerup", 40, 40, 2));
    expect(getTabSlide()).toBeNull();
    expect(releases).toEqual([]);
    stop();
  });

  it("ignores a swipe that starts on the system edge", () => {
    const { surface, releases, stop } = mountSession();
    surface.dispatchEvent(pointer("pointerdown", 12));
    surface.dispatchEvent(pointer("pointermove", 80));
    surface.dispatchEvent(pointer("pointerup", 80));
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
