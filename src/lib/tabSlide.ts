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
