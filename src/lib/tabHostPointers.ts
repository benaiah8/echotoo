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
import {
  TAB_SWIPE_EDGE_PX,
  tabSwipeBlockedByTarget,
  tabSwipeShouldClaim,
  tabSwipeShouldComplete,
  tabSwipeShouldYieldToScroll,
} from "./tabSwipe";

type PointerTrack = {
  id: number;
  x: number;
  y: number;
  t: number;
  claimed: boolean;
  tab: MajorTabId;
};

export function attachTabHostPointerListeners(
  host: HTMLElement,
  handlers: {
    down: (event: PointerEvent) => void;
    move: (event: PointerEvent) => void;
    end: (event: PointerEvent) => void;
  },
): () => void {
  host.addEventListener("pointerdown", handlers.down);
  host.addEventListener("pointermove", handlers.move);
  host.addEventListener("pointerup", handlers.end);
  host.addEventListener("pointercancel", handlers.end);
  return () => {
    host.removeEventListener("pointerdown", handlers.down);
    host.removeEventListener("pointermove", handlers.move);
    host.removeEventListener("pointerup", handlers.end);
    host.removeEventListener("pointercancel", handlers.end);
  };
}

export function createTabHostPointerSession(input: {
  getActiveTab: () => string;
  isCovered: () => boolean;
  getUserId: () => string | null;
  measureWidth: (tab: MajorTabId) => number;
  pathFor: (tab: MajorTabId) => string;
  onRelease: (id: number, complete: boolean) => void;
}): {
  down: (event: PointerEvent) => void;
  move: (event: PointerEvent) => void;
  end: (event: PointerEvent) => void;
  cancel: () => void;
} {
  let pointer: PointerTrack | null = null;
  let width = 0;

  const down = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    const activeTab = input.getActiveTab();
    if ((input.isCovered() && activeTab !== "create") || getTabSlide()) return;
    if (!isMajorTab(activeTab)) return;
    if (event.clientX <= TAB_SWIPE_EDGE_PX) return;
    if (tabSwipeBlockedByTarget(event.target)) return;
    pointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: performance.now(),
      claimed: false,
      tab: activeTab,
    };
  };

  const move = (event: PointerEvent) => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.claimed) {
      if (tabSwipeShouldYieldToScroll(dx, dy)) {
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
      width = input.measureWidth(pointer.tab) || window.innerWidth;
      beginTabGesture({
        from: pointer.tab,
        to,
        path: input.pathFor(to),
        sign: direction === "forward" ? 1 : -1,
      });
      const host = event.currentTarget;
      if (host instanceof Element) {
        try {
          host.setPointerCapture?.(event.pointerId);
        } catch {
          // A cancelled or synthetic pointer cannot be captured. Painting still runs.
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
    if (!pointer || pointer.id !== event.pointerId) return;
    const tracked = pointer;
    pointer = null;
    const current = getTabSlide();
    if (!tracked.claimed || !current) return;
    const dx = event.clientX - tracked.x;
    const dt = Math.max(1, performance.now() - tracked.t);
    const toward =
      (current.sign === 1 && dx < 0) || (current.sign === -1 && dx > 0);
    const progress = toward
      ? Math.min(1, Math.abs(dx) / (width || window.innerWidth))
      : 0;
    const velocity = toward ? Math.abs(dx) / dt : 0;
    const stopClick = (click: Event) => {
      click.preventDefault();
      click.stopPropagation();
      document.removeEventListener("click", stopClick, true);
    };
    document.addEventListener("click", stopClick, true);
    window.setTimeout(
      () => document.removeEventListener("click", stopClick, true),
      400,
    );
    input.onRelease(current.id, tabSwipeShouldComplete(progress, velocity));
  };

  return {
    down,
    move,
    end,
    cancel: () => {
      pointer = null;
    },
  };
}
