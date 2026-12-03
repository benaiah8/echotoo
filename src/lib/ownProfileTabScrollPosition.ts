/**
 * Own-profile tab window-scroll persistence.
 * Home and Profile share document scroll; Profile keeps an independent Y so
 * paint-first / keep-alive tab switches do not inherit Home's position.
 *
 * Does not use Home feed-key storage or F3/F4 helpers.
 */

import { getDocumentMaxScrollY } from "./homeBrowseScrollPosition";

export const OWN_PROFILE_TAB_SCROLL_SS_KEY = "own_profile_tab_scroll_v1";

/** In-memory mirror — leave prefers this over post-switch window.scrollY. */
let memoryY = 0;
let hasMemory = false;

export function saveOwnProfileTabScrollPosition(y: number): void {
  const next = Math.max(0, Number.isFinite(y) ? y : 0);
  memoryY = next;
  hasMemory = true;
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(
      OWN_PROFILE_TAB_SCROLL_SS_KEY,
      JSON.stringify({ v: 1, y: next })
    );
  } catch {
    // ignore storage errors
  }
}

export function getOwnProfileTabScrollPosition(): number {
  if (hasMemory) return memoryY;
  try {
    if (typeof sessionStorage === "undefined") return 0;
    const raw = sessionStorage.getItem(OWN_PROFILE_TAB_SCROLL_SS_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { y?: unknown };
    if (parsed && typeof parsed.y === "number" && Number.isFinite(parsed.y)) {
      memoryY = Math.max(0, parsed.y);
      hasMemory = true;
      return memoryY;
    }
  } catch {
    // ignore parse/storage errors
  }
  return 0;
}

/** Explicit top (publish / re-tap) — returning Profile must not revive an older Y. */
export function clearOwnProfileTabScrollPosition(): void {
  saveOwnProfileTabScrollPosition(0);
}

/**
 * Position to persist when Profile leaves the shell.
 * Prefer last Profile-owned Y only — never trust window.scrollY after Home's
 * layout effect may have already restored Home's position (Home mounts first).
 */
export function resolveOwnProfileScrollYForLeave(args: {
  latestY: number;
}): number {
  return Math.max(0, Number.isFinite(args.latestY) ? args.latestY : 0);
}

/**
 * Restore target for Profile shell show.
 * Uses the canonical saved Profile Y (memory/session), not window.scrollY.
 * First visit / cleared → 0. Optional latestY is ignored for authority so a
 * fresh component ref cannot wipe a session-hydrated position.
 */
export function resolveOwnProfileScrollYForRestore(_args?: {
  latestY?: number;
  storedY?: number;
}): number {
  return getOwnProfileTabScrollPosition();
}

export function shouldTrackOwnProfileWindowScroll(args: {
  isProfileShellVisible: boolean;
}): boolean {
  return args.isProfileShellVisible;
}

export function isStaleOwnProfileScrollRestore(args: {
  scheduledGeneration: number;
  currentGeneration: number;
}): boolean {
  return args.scheduledGeneration !== args.currentGeneration;
}

export function clampOwnProfileScrollY(y: number, maxScrollY: number): number {
  if (!Number.isFinite(y) || y <= 0) return 0;
  if (!Number.isFinite(maxScrollY) || maxScrollY <= 0) return 0;
  return Math.min(y, maxScrollY);
}

/**
 * Apply Profile restore target to window scroll.
 * Always applies Y=0 when target ≤ 0 (first visit / cleared).
 * Returns applied Y, or -1 when document is not tall enough yet (caller may retry).
 */
export function applyOwnProfileScrollRestore(
  targetY: number,
  scrollTo: (y: number) => void = (y) =>
    window.scrollTo({ top: y, behavior: "auto" }),
  maxScrollY: number = getDocumentMaxScrollY()
): number {
  if (!Number.isFinite(targetY) || targetY <= 0) {
    scrollTo(0);
    return 0;
  }
  if (maxScrollY <= 0) {
    return -1;
  }
  const y = clampOwnProfileScrollY(targetY, maxScrollY);
  scrollTo(y);
  return y;
}

/** Test-only: reset module memory (sessionStorage stubbed separately). */
export function __resetOwnProfileTabScrollPositionForTests(): void {
  memoryY = 0;
  hasMemory = false;
}
