/**
 * Major-tab order and the presentation contract.
 * A finger gesture may show the committed tab and one adjacent tab.
 * It does not write history until the gesture completes.
 * Bottom-tab taps do not use this presentation. They navigate immediately.
 */

/**
 * Create stays off this list. It is a routed flow with its own draft and media
 * owner, not a retained feed pane. A swipe must not mount that flow.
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

export function isMajorTab(tab: string | null | undefined): tab is MajorTabId {
  return MAJOR_TAB_ORDER.includes(tab as MajorTabId);
}

export function adjacentMajorTab(
  tab: MajorTabId,
  direction: "forward" | "back",
): MajorTabId | null {
  const index = MAJOR_TAB_ORDER.indexOf(tab);
  const next = direction === "forward" ? index + 1 : index - 1;
  return MAJOR_TAB_ORDER[next] ?? null;
}
