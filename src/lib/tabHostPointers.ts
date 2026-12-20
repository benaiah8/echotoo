/**
 * Pointer session for the shared tab host.
 * Listeners are native so a composer portaled into the host still reaches
 * them. React's own listeners follow the React tree, which does not include
 * the host when the route owns the composer.
 */

import {
  adjacentMajorTab,
  isMajorTab,
  type MajorTabId,
} from "./tabSlide";
import {
  beginTabGesture,
  getTabSlide,
  paintTabGesture,
} from "./tabSlideSession";
import { noteStability } from "./iosStabilityDiagnostics";
import { noteTabSwipeOutcome } from "./tabTransitionDebug";
import {
  TAB_SWIPE_EDGE_PX,
  tabSwipeBlockedByTarget,
  tabSwipeScrollerSample,
  tabSwipeShouldClaim,
  tabSwipeShouldComplete,
  tabSwipeShouldYieldToScroll,
} from "./tabSwipe";

type PointerTrack = {
  id: number;
  x: number;
  y: number;
  t: number;
  dx: number;
  claimed: boolean;
  tab: MajorTabId;
  to: MajorTabId | null;
  captureAcquired: boolean;
  scrollerTouchAction: string;
  scrollerRole: string;
  lock: "none" | "horizontal" | "vertical";
  claimDx: number;
  sign: 1 | -1 | 0;
};

type SwipeOutcome = {
  id: number;
  from: MajorTabId;
  to: MajorTabId | null;
  claimed: boolean;
  dx: number;
  durationMs: number;
  eligible: boolean;
  terminal: string;
  captured: boolean;
  complete: boolean;
  reason: string;
  captureAcquired: boolean;
  scrollerTouchAction: string;
  scrollerRole: string;
  lock: "none" | "horizontal" | "vertical";
  claimDx: number;
  sign: 1 | -1 | 0;
};

function recordSwipeOutcome(outcome: SwipeOutcome): void {
  const detail = {
    gesture: outcome.id,
    gestureId: outcome.id,
    from: outcome.from,
    to: outcome.to ?? "",
    claimed: outcome.claimed,
    dx: Math.round(outcome.dx),
    durationMs: Math.round(outcome.durationMs),
    eligible: outcome.eligible,
    terminal: outcome.terminal,
    captured: outcome.captured,
    complete: outcome.complete,
    reason: outcome.reason,
    input: "pointer",
    captureAcquired: outcome.captureAcquired,
    scrollerTouchAction: outcome.scrollerTouchAction,
    scrollerRole: outcome.scrollerRole,
    lock: outcome.lock,
    claimDx: Math.round(outcome.claimDx),
    sign: outcome.sign,
  };
  noteStability("tab_swipe", detail);
  noteTabSwipeOutcome(detail);
}

export type TabHostPointerHandlers = {
  down: (event: PointerEvent) => void;
  move: (event: PointerEvent) => void;
  end: (event: PointerEvent) => void;
  cancelPointer: (event: PointerEvent) => void;
  lostCapture: (event: PointerEvent) => void;
};

export function attachTabHostPointerListeners(
  host: HTMLElement,
  handlers: TabHostPointerHandlers,
): () => void {
  host.addEventListener("pointerdown", handlers.down);
  host.addEventListener("pointermove", handlers.move);
  host.addEventListener("pointerup", handlers.end);
  host.addEventListener("pointercancel", handlers.cancelPointer);
  host.addEventListener("lostpointercapture", handlers.lostCapture);
  return () => {
    host.removeEventListener("pointerdown", handlers.down);
    host.removeEventListener("pointermove", handlers.move);
    host.removeEventListener("pointerup", handlers.end);
    host.removeEventListener("pointercancel", handlers.cancelPointer);
    host.removeEventListener("lostpointercapture", handlers.lostCapture);
  };
}

export function createTabHostPointerSession(input: {
  getActiveTab: () => string;
  isCovered: () => boolean;
  getUserId: () => string | null;
  measureWidth: (tab: MajorTabId) => number;
  pathFor: (tab: MajorTabId) => string;
  onRelease: (id: number, complete: boolean) => void;
}): TabHostPointerHandlers & {
  cancel: () => void;
  dispose: () => void;
} {
  let pointer: PointerTrack | null = null;
  let width = 0;
  let hostEl: HTMLElement | null = null;
  let capturedId: number | null = null;
  let suppressClick: ((click: Event) => void) | null = null;
  let settledPointerId: number | null = null;

  const clearClickSuppression = () => {
    if (!suppressClick) return;
    document.removeEventListener("click", suppressClick, true);
    suppressClick = null;
  };

  const armClickSuppression = () => {
    clearClickSuppression();
    const stopClick = (click: Event) => {
      click.preventDefault();
      click.stopPropagation();
      clearClickSuppression();
    };
    suppressClick = stopClick;
    document.addEventListener("click", stopClick, true);
  };

  const releaseCapture = (pointerId: number) => {
    if (capturedId !== pointerId || !hostEl) {
      capturedId = null;
      return;
    }
    try {
      hostEl.releasePointerCapture?.(pointerId);
    } catch {
      // Capture may already be gone after cancel or lostpointercapture.
    }
    capturedId = null;
  };

  const abandonClaimedGesture = () => {
    const current = getTabSlide();
    if (!current || current.phase === "commit") return;
    input.onRelease(current.id, false);
  };

  const finishPointer = (
    event: PointerEvent,
    mode: "release" | "cancel",
  ) => {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (settledPointerId === event.pointerId) return;
    const tracked = pointer;
    const captured = hostEl?.hasPointerCapture?.(tracked.id) === true;
    pointer = null;
    settledPointerId = event.pointerId;
    releaseCapture(tracked.id);
    const current = getTabSlide();
    const durationMs = Math.max(1, performance.now() - tracked.t);
    if (!tracked.claimed || !current) {
      clearClickSuppression();
      return;
    }
    if (mode === "cancel") {
      clearClickSuppression();
      abandonClaimedGesture();
      recordSwipeOutcome({
        id: current.id,
        from: tracked.tab,
        to: tracked.to,
        claimed: true,
        dx: event.clientX - tracked.x,
        durationMs,
        eligible: false,
        terminal: event.type,
        captured,
        complete: false,
        reason: event.type === "lostpointercapture" ? "capture-lost" : "pointer-cancel",
        captureAcquired: tracked.captureAcquired,
        scrollerTouchAction: tracked.scrollerTouchAction,
        scrollerRole: tracked.scrollerRole,
        lock: tracked.lock,
        claimDx: tracked.claimDx,
        sign: tracked.sign,
      });
      return;
    }
    const dx = event.clientX - tracked.x;
    const toward =
      (current.sign === 1 && dx < 0) || (current.sign === -1 && dx > 0);
    const progress = toward
      ? Math.min(1, Math.abs(dx) / (width || window.innerWidth))
      : 0;
    const velocity = toward ? Math.abs(dx) / durationMs : 0;
    const eligible = tabSwipeShouldComplete(progress, velocity);
    armClickSuppression();
    input.onRelease(current.id, eligible);
    recordSwipeOutcome({
      id: current.id,
      from: tracked.tab,
      to: tracked.to,
      claimed: true,
      dx,
      durationMs,
      eligible,
      terminal: event.type,
      captured,
      complete: eligible,
      reason: eligible ? "commit" : toward ? "below-threshold" : "reversed",
      captureAcquired: tracked.captureAcquired,
      scrollerTouchAction: tracked.scrollerTouchAction,
      scrollerRole: tracked.scrollerRole,
      lock: tracked.lock,
      claimDx: tracked.claimDx,
      sign: tracked.sign,
    });
  };

  const down = (event: PointerEvent) => {
    clearClickSuppression();
    settledPointerId = null;
    if (!event.isPrimary || event.button !== 0) return;
    const activeTab = input.getActiveTab();
    if ((input.isCovered() && activeTab !== "create") || getTabSlide()) return;
    if (!isMajorTab(activeTab)) return;
    if (event.clientX <= TAB_SWIPE_EDGE_PX) return;
    if (tabSwipeBlockedByTarget(event.target)) return;
    if (event.currentTarget instanceof HTMLElement) {
      hostEl = event.currentTarget;
    }
    pointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: performance.now(),
      dx: 0,
      claimed: false,
      tab: activeTab,
      to: null,
      captureAcquired: false,
      scrollerTouchAction: "",
      scrollerRole: "",
      lock: "none",
      claimDx: 0,
      sign: 0,
    };
  };

  const move = (event: PointerEvent) => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.dx = dx;
    if (!pointer.claimed) {
      if (tabSwipeShouldYieldToScroll(dx, dy)) {
        pointer.lock = "vertical";
        pointer = null;
        return;
      }
      if (!tabSwipeShouldClaim(dx, dy)) return;
      const direction = dx < 0 ? "forward" : "back";
      const to = adjacentMajorTab(pointer.tab, direction);
      if (!to) {
        pointer = null;
        return;
      }
      if (!input.getUserId() && to !== "home") {
        pointer = null;
        return;
      }
      pointer.claimed = true;
      pointer.to = to;
      pointer.lock = "horizontal";
      pointer.claimDx = dx;
      pointer.sign = direction === "forward" ? 1 : -1;
      const scroller = tabSwipeScrollerSample(event.target);
      pointer.scrollerTouchAction = scroller.touchAction;
      pointer.scrollerRole = scroller.role;
      width = input.measureWidth(pointer.tab) || window.innerWidth;
      beginTabGesture({
        from: pointer.tab,
        to,
        path: input.pathFor(to),
        sign: direction === "forward" ? 1 : -1,
      });
      const host = event.currentTarget;
      if (host instanceof HTMLElement) {
        hostEl = host;
        try {
          host.setPointerCapture?.(event.pointerId);
          capturedId = event.pointerId;
          pointer.captureAcquired = host.hasPointerCapture?.(event.pointerId) === true;
        } catch {
          // A cancelled or synthetic pointer cannot be captured. Painting still runs.
          pointer.captureAcquired = false;
        }
      }
    }
    const span = width || window.innerWidth;
    const current = getTabSlide();
    const toward =
      (current?.sign === 1 && dx < 0) || (current?.sign === -1 && dx > 0);
    paintTabGesture(toward ? Math.min(1, Math.abs(dx) / span) : 0, false);
  };

  const end = (event: PointerEvent) => {
    finishPointer(event, "release");
  };

  const cancelPointer = (event: PointerEvent) => {
    finishPointer(event, "cancel");
  };

  const lostCapture = (event: PointerEvent) => {
    if (capturedId !== event.pointerId) return;
    // Touch starts with implicit capture on the pane. Claiming transfers
    // capture to the host, and the pane's lostpointercapture bubbles here
    // while the host still owns the pointer. That transfer is not a cancel.
    if (event.target !== event.currentTarget) return;
    if (hostEl?.hasPointerCapture?.(event.pointerId)) return;
    finishPointer(event, "cancel");
  };

  const cancel = () => {
    const tracked = pointer;
    pointer = null;
    settledPointerId = tracked?.id ?? settledPointerId;
    if (tracked) releaseCapture(tracked.id);
    clearClickSuppression();
    if (tracked?.claimed) abandonClaimedGesture();
  };

  return {
    down,
    move,
    end,
    cancelPointer,
    lostCapture,
    cancel,
    dispose: () => {
      cancel();
      hostEl = null;
    },
  };
}
