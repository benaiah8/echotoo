import {
  retainedPaneMaxScrollY,
  writeRetainedPaneScrollTop,
} from "./tabSwipe";

/**
 * Home browse feed scroll persistence helpers.
 * The retained Home pane owns scrolling; these helpers keep the last visible
 * Home Y and restore it on that pane when Home becomes active again.
 *
 * Cold document reload is different from tab return: reload must start at top
 * and must not re-apply a stale localStorage Y from a prior session scroll.
 */


export const HOME_BROWSE_SCROLL_STORAGE_PREFIX = "home_scroll:";

/** Legacy `performance.navigation.type` value for reload. */
export const LEGACY_PERFORMANCE_NAVIGATION_TYPE_RELOAD = 1;

/**
 * True when this document was opened via a browser reload.
 * Prefers PerformanceNavigationTiming; falls back to deprecated
 * `performance.navigation.type`. Injectables support tests.
 */
function defaultNavigationEntries(): Array<{ type?: string }> {
  try {
    if (
      typeof performance === "undefined" ||
      typeof performance.getEntriesByType !== "function"
    ) {
      return [];
    }
    return performance.getEntriesByType("navigation") as Array<{
      type?: string;
    }>;
  } catch {
    return [];
  }
}

function defaultLegacyNavigationType(): number | null {
  try {
    const nav = (
      performance as Performance & {
        navigation?: { type?: number };
      }
    )?.navigation;
    return typeof nav?.type === "number" ? nav.type : null;
  } catch {
    return null;
  }
}

export function isDocumentReloadNavigation(
  getNavigationEntries: () => Array<{ type?: string }> = defaultNavigationEntries,
  getLegacyNavigationType: () => number | null = defaultLegacyNavigationType
): boolean {
  const entry = getNavigationEntries()[0];
  if (entry && typeof entry.type === "string") {
    return entry.type === "reload";
  }
  return getLegacyNavigationType() === LEGACY_PERFORMANCE_NAVIGATION_TYPE_RELOAD;
}

/**
 * Mount/key storage restore. Pass `blockStoredRestore` after a cold
 * document reload so mount/key passes do not reapply a stale Y while
 * reload initialization is still active.
 * After init completes, subsequent key changes in the same session may restore.
 */
export function shouldRestoreHomeBrowseScrollFromStorageOnMount(args: {
  blockStoredRestore: boolean;
}): boolean {
  return !args.blockStoredRestore;
}

/**
 * Document-reload scroll ownership window.
 * Active from cold reload until {@link shouldCompleteHomeBrowseReloadScrollInit}
 * releases it — covers interest/filter feed-key hydration, not tab returns.
 */
export function isHomeBrowseReloadScrollInitActive(args: {
  isDocumentReload: boolean;
  initComplete: boolean;
}): boolean {
  return args.isDocumentReload && !args.initComplete;
}

/**
 * Release reload scroll init when Home browse identity can settle without a timer:
 * interest prefs gate ready (or unused) and Home shell visible outside search.
 * Tab returns must not re-open this window (`initComplete` stays true for the JS lifetime).
 */
export function shouldCompleteHomeBrowseReloadScrollInit(args: {
  interestPrefsReady: boolean;
  homeShellVisible: boolean;
  homePostSearchActive: boolean;
}): boolean {
  return (
    args.interestPrefsReady &&
    args.homeShellVisible &&
    !args.homePostSearchActive
  );
}

/**
 * While reload init is active, each browse feed key must pin to top and must
 * not restore a deep stored Y (zero only the current key).
 */
export function planHomeBrowseReloadInitFeedKeyScroll(args: {
  reloadInitActive: boolean;
}): { pinCurrentKeyToTop: boolean; blockStorageRestore: boolean } {
  if (!args.reloadInitActive) {
    return { pinCurrentKeyToTop: false, blockStorageRestore: false };
  }
  return { pinCurrentKeyToTop: true, blockStorageRestore: true };
}

export function homeBrowseScrollStorageKey(feedCacheKey: string): string {
  return `${HOME_BROWSE_SCROLL_STORAGE_PREFIX}${feedCacheKey}`;
}

export function saveHomeBrowseScrollPosition(
  feedCacheKey: string,
  y: number
): void {
  try {
    localStorage.setItem(
      homeBrowseScrollStorageKey(feedCacheKey),
      JSON.stringify({ v: 1, y: Math.max(0, y) })
    );
  } catch {
    // ignore storage errors
  }
}

export function getHomeBrowseScrollPosition(feedCacheKey: string): number {
  try {
    const raw = localStorage.getItem(homeBrowseScrollStorageKey(feedCacheKey));
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { y?: unknown };
    if (parsed && typeof parsed.y === "number" && Number.isFinite(parsed.y)) {
      return Math.max(0, parsed.y);
    }
  } catch {
    // ignore parse/storage errors
  }
  return 0;
}

/**
 * Whether Home should update its browse scroll tracking from shared window scroll.
 * Hidden Home must ignore other tabs' document scroll (often ~0 after layout collapse).
 */
export function shouldTrackHomeBrowseWindowScroll(args: {
  isHomeTabActive: boolean;
  homePostSearchActive: boolean;
}): boolean {
  return args.isHomeTabActive && !args.homePostSearchActive;
}

/**
 * Position to persist when leaving Home.
 * Prefer in-memory Y captured while Home was visible; do not trust collapsed
 * window.scrollY≈0 over a positive tracked value.
 */
export function resolveHomeBrowseScrollYForLeave(args: {
  latestY: number;
  windowY: number;
}): number {
  const latest = Math.max(0, Number.isFinite(args.latestY) ? args.latestY : 0);
  const win = Math.max(0, Number.isFinite(args.windowY) ? args.windowY : 0);
  if (latest > 0) return latest;
  if (win > 0) return win;
  return 0;
}

/** Prefer in-memory tracked Y, else stored Y for the current feed key. */
export function resolveHomeBrowseScrollYForRestore(args: {
  latestY: number;
  storedY: number;
}): number {
  const latest = Math.max(0, Number.isFinite(args.latestY) ? args.latestY : 0);
  const stored = Math.max(0, Number.isFinite(args.storedY) ? args.storedY : 0);
  if (latest > 0) return latest;
  return stored;
}

export function clampHomeBrowseScrollY(y: number, maxScrollY: number): number {
  if (!Number.isFinite(y) || y <= 0) return 0;
  if (!Number.isFinite(maxScrollY) || maxScrollY <= 0) return 0;
  return Math.min(y, maxScrollY);
}

export function getDocumentMaxScrollY(
  win: Pick<Window, "innerHeight"> = window,
  doc: Document = document
): number {
  const el = doc.documentElement;
  const body = doc.body;
  const scrollHeight = Math.max(
    el?.scrollHeight ?? 0,
    body?.scrollHeight ?? 0
  );
  const view = win.innerHeight ?? 0;
  return Math.max(0, scrollHeight - view);
}

/**
 * Apply a restore target to the owning Home scroll surface.
 * Returns the applied Y, or -1 when the surface is not laid out yet (caller may retry once).
 */
/**
 * F3: explicit filter changes scroll to top only when the browse feed identity
 * changes, unless the action already returns Home to the top (Clear / re-tap).
 */
export function planHomeFilterScrollToTop(args: {
  currentKey: string;
  nextKey: string;
  forceEvenIfUnchanged?: boolean;
}): boolean {
  if (args.forceEvenIfUnchanged) return true;
  return args.currentKey !== args.nextKey;
}

/** A restore scheduled before a newer filter transition must not run. */
export function isStaleHomeBrowseScrollRestore(args: {
  scheduledGeneration: number;
  currentGeneration: number;
}): boolean {
  return args.scheduledGeneration !== args.currentGeneration;
}

export function applyHomeBrowseScrollRestore(
  targetY: number,
  scrollTo: (y: number) => void = (y) => {
    writeRetainedPaneScrollTop("home", y);
  },
  maxScrollY: number = retainedPaneMaxScrollY("home")
): number {
  if (!Number.isFinite(targetY) || targetY <= 0) {
    scrollTo(0);
    return 0;
  }
  if (maxScrollY <= 0) {
    return -1;
  }
  const y = clampHomeBrowseScrollY(targetY, maxScrollY);
  scrollTo(y);
  return y;
}
