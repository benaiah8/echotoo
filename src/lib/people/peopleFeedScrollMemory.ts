/**
 * In-memory feed offsets for People segments.
 * Not persisted. Hidden lists (no layout box) must not overwrite a real offset.
 */
const memory = new Map<string, number>();

export const PEOPLE_DISCOVER_EVENTS_SCROLL_KEY = "discover-events";
export const PEOPLE_DISCOVER_COMBINED_SCROLL_KEY = "discover-combined";
export const PEOPLE_DISCOVER_TODAY_SCROLL_KEY = "discover-today";
export const PEOPLE_DISCOVER_TODAY_EVENTS_SCROLL_KEY = "discover-today-events";
export const PEOPLE_DISCOVER_TODAY_PLANS_SCROLL_KEY = "discover-today-plans";

export function peopleTodayScrollKey(
  feed: "today-both" | "today-events" | "today-plans"
): string {
  if (feed === "today-events") return PEOPLE_DISCOVER_TODAY_EVENTS_SCROLL_KEY;
  if (feed === "today-plans") return PEOPLE_DISCOVER_TODAY_PLANS_SCROLL_KEY;
  return PEOPLE_DISCOVER_TODAY_SCROLL_KEY;
}
export const PEOPLE_OPEN_PLANS_SCROLL_KEY = "open-plans";

export function rememberPeopleFeedScroll(key: string, root: HTMLElement): void {
  if (root.clientHeight <= 0) return;
  memory.set(key, root.scrollTop);
}

/**
 * Applies a saved offset once the list is laid out and tall enough to hold it.
 * Returns false when the caller should retry after the next size change.
 * Does not replace a saved offset with a clamped one.
 */
export function restorePeopleFeedScroll(key: string, root: HTMLElement): boolean {
  if (root.clientHeight <= 0) return false;
  const saved = memory.get(key);
  if (saved == null) return true;
  const max = Math.max(0, root.scrollHeight - root.clientHeight);
  if (saved > max + 1) return false;
  if (Math.abs(root.scrollTop - saved) > 1) {
    root.scrollTop = saved;
  }
  return true;
}

/**
 * Phase 3E — PeopleFeedList restore gate for Combined/Today.
 * Attempt only when the feed was hidden or a prior restore needs retry.
 * Does not run on every row-count change (avoids backward snaps).
 */
export function tryPeopleFeedScrollRestore(opts: {
  key: string;
  root: HTMLElement;
  hidden: boolean;
  pending: boolean;
  hasMore: boolean;
}): {
  didAttempt: boolean;
  restored: boolean;
  hidden: boolean;
  pending: boolean;
} {
  if (opts.root.clientHeight <= 0) {
    return { didAttempt: false, restored: false, hidden: true, pending: true };
  }
  if (!opts.hidden && !opts.pending) {
    return {
      didAttempt: false,
      restored: true,
      hidden: false,
      pending: false,
    };
  }
  const restored = restorePeopleFeedScroll(opts.key, opts.root);
  return {
    didAttempt: true,
    restored,
    hidden: false,
    pending: !restored && opts.hasMore,
  };
}

export function readPeopleFeedScroll(key: string): number | undefined {
  return memory.get(key);
}

export function clearPeopleFeedScroll(key: string): void {
  memory.delete(key);
}
