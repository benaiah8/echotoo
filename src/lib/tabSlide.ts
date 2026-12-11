/**
 * Visual presentation for major-tab slides. The URL stays the committed route.
 * A transition may show two surfaces. It does not write history until complete.
 * Cancellation leaves the committed tab in place.
 *
 * Major order is Home, People, Messages, Profile. Non-adjacent moves are one
 * slide in that direction, not a walk through the tabs between them.
 * Horizontal carousels, Duo, vertical scroll, text fields, and overlays do not
 * use this gesture. Native and browser back stay on the history entry.
 */

export const MAJOR_TAB_ORDER = ["home", "people", "messages", "profile"] as const;

export type MajorTabId = (typeof MAJOR_TAB_ORDER)[number];

export type TabSlideState<T extends string> =
  | { phase: "settled"; committed: T }
  | { phase: "transition"; committed: T; from: T; to: T };

export function settledTabSlide<T extends string>(committed: T): TabSlideState<T> {
  return { phase: "settled", committed };
}

export function presentedTabs<T extends string>(state: TabSlideState<T>): T[] {
  if (state.phase === "settled") return [state.committed];
  return state.from === state.to ? [state.committed] : [state.from, state.to];
}

/** Interaction and media stay on the committed route until the slide completes. */
export function interactiveTab<T extends string>(state: TabSlideState<T>): T {
  return state.committed;
}

export function tabSlideDirection(
  from: string,
  to: string,
): "forward" | "back" | "none" {
  const a = MAJOR_TAB_ORDER.indexOf(from as MajorTabId);
  const b = MAJOR_TAB_ORDER.indexOf(to as MajorTabId);
  if (a < 0 || b < 0 || a === b) return "none";
  return b > a ? "forward" : "back";
}

export function beginTabSlide<T extends string>(
  state: TabSlideState<T>,
  destination: T,
): TabSlideState<T> {
  if (destination === state.committed) return settledTabSlide(state.committed);
  return {
    phase: "transition",
    committed: state.committed,
    from: state.committed,
    to: destination,
  };
}

export function completeTabSlide<T extends string>(
  state: TabSlideState<T>,
): { state: TabSlideState<T>; commit: T | null } {
  if (state.phase === "settled") return { state, commit: null };
  return { state: settledTabSlide(state.to), commit: state.to };
}

export function cancelTabSlide<T extends string>(
  state: TabSlideState<T>,
): TabSlideState<T> {
  return settledTabSlide(state.committed);
}

export const TAB_SLIDE_MS = 280;
export const TAB_SLIDE_EASING = "cubic-bezier(0.33, 1, 0.68, 1)";

export function isMajorTab(tab: string | null | undefined): tab is MajorTabId {
  return MAJOR_TAB_ORDER.includes(tab as MajorTabId);
}

export type LiveTabSlide = {
  id: number;
  from: MajorTabId;
  to: MajorTabId;
  path: string;
  /** True after the single navigate has been requested. */
  committing: boolean;
};

export type TabSlideSession = {
  slide: LiveTabSlide | null;
  seq: number;
  scrollY: Partial<Record<MajorTabId, number>>;
};

export type TabSlideRequestEffect =
  | { type: "refresh" }
  | { type: "navigate"; path: string }
  | { type: "slide" }
  | { type: "ignore" }
  | { type: "cancel" };

export function reduceTabSlideRequest(
  session: TabSlideSession,
  input: {
    from: MajorTabId | null;
    to: MajorTabId;
    path: string;
    reduceMotion: boolean;
  },
): { session: TabSlideSession; effect: TabSlideRequestEffect } {
  if (input.reduceMotion || !input.from) {
    return {
      session: { ...session, slide: null },
      effect: { type: "navigate", path: input.path },
    };
  }
  const slide = session.slide;
  if (!slide && input.from === input.to) {
    return { session, effect: { type: "refresh" } };
  }
  if (slide && slide.to === input.to) {
    return { session, effect: { type: "ignore" } };
  }
  if (slide && input.to === slide.from) {
    return {
      session: { ...session, slide: null },
      effect: { type: "cancel" },
    };
  }
  if (!slide && input.from === input.to) {
    return { session, effect: { type: "refresh" } };
  }
  const next: LiveTabSlide = {
    id: session.seq + 1,
    from: slide?.from ?? input.from,
    to: input.to,
    path: input.path,
    committing: false,
  };
  return {
    session: { ...session, seq: next.id, slide: next },
    effect: { type: "slide" },
  };
}

export function markTabSlideCommitting(session: TabSlideSession, id: number): TabSlideSession {
  if (!session.slide || session.slide.id !== id || session.slide.committing) return session;
  return { ...session, slide: { ...session.slide, committing: true } };
}

export function clearTabSlideIfCurrent(session: TabSlideSession, id: number): TabSlideSession {
  if (!session.slide || session.slide.id !== id) return session;
  return { ...session, slide: null };
}

/** Incoming translate starts offscreen. Forward moves the outgoing pane left. */
export function tabSlideOffsetPercent(
  tab: MajorTabId,
  slide: Pick<LiveTabSlide, "from" | "to">,
  shifted: boolean,
): number {
  const forward = tabSlideDirection(slide.from, slide.to) !== "back";
  const sign = forward ? 1 : -1;
  if (tab === slide.from) return shifted ? -100 * sign : 0;
  if (tab === slide.to) return shifted ? 0 : 100 * sign;
  return 0;
}
