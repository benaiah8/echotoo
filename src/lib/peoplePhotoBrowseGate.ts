/**
 * Simplified Discover/Duo browsing photo requirement.
 *
 * Runtime-only latch (no person-id history, no localStorage). Survives tab
 * switches and remounts for the same viewer; clears on account change and on
 * genuine app restart. Eligible viewers never activate.
 *
 * Published external-store state is only `{ userId, required }` — a cached
 * object reused until those fields change. Scroll/Duo counters stay internal
 * so accumulation does not notify React on every gesture.
 */

import { resolveViewerPhotoEligibility } from "./peoplePhotoPromptPolicy";

/** Meaningful Discover scroll ≈ one viewport before required UI. */
export const PEOPLE_PHOTO_BROWSE_DISCOVER_VIEWPORT_RATIO = 1;

/** Completed Duo card ownership changes before required UI. */
export const PEOPLE_PHOTO_BROWSE_DUO_COMPLETED_TRANSITIONS = 2;

/** Published UI state for `useSyncExternalStore` — primitives only. */
export type PeoplePhotoBrowseGateSnapshot = {
  userId: string | null;
  required: boolean;
};

type GateRecord = {
  userId: string;
  required: boolean;
  /** Internal — not part of the published snapshot. */
  scrollAccumPx: number;
  /** Internal — not part of the published snapshot. */
  duoCompletedTransitions: number;
};

const EMPTY_SNAPSHOT: PeoplePhotoBrowseGateSnapshot = Object.freeze({
  userId: null,
  required: false,
});

let active: GateRecord | null = null;
let published: PeoplePhotoBrowseGateSnapshot = EMPTY_SNAPSHOT;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Publish UI state. Returns true when listeners were notified.
 * Same `userId` + `required` → keep the prior object reference (no notify).
 */
function publish(next: PeoplePhotoBrowseGateSnapshot): boolean {
  if (
    published.userId === next.userId &&
    published.required === next.required
  ) {
    return false;
  }
  published =
    next.userId === null && next.required === false
      ? EMPTY_SNAPSHOT
      : Object.freeze({ userId: next.userId, required: next.required });
  emit();
  return true;
}

function publishFromActive(): boolean {
  if (!active) return publish(EMPTY_SNAPSHOT);
  return publish({ userId: active.userId, required: active.required });
}

function isConfirmedNoPhoto(userId: string): boolean {
  return resolveViewerPhotoEligibility(userId) === "no-photo";
}

function ensureRecord(userId: string): GateRecord {
  if (active?.userId === userId) return active;
  active = {
    userId,
    required: false,
    scrollAccumPx: 0,
    duoCompletedTransitions: 0,
  };
  return active;
}

export function subscribePeoplePhotoBrowseGate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Cached published snapshot. Consecutive calls with no published change
 * return the exact same object reference (React `useSyncExternalStore` contract).
 */
export function getPeoplePhotoBrowseGateSnapshot(): PeoplePhotoBrowseGateSnapshot {
  return published;
}

/** Bind / switch active viewer. Different account → fresh latch. */
export function bindPeoplePhotoBrowseGateViewer(userId: string | null): void {
  if (!userId) {
    if (active) {
      active = null;
      publishFromActive();
    }
    return;
  }
  if (active?.userId === userId) {
    syncPeoplePhotoBrowseGateWithEligibility(userId);
    return;
  }
  active = {
    userId,
    required: false,
    scrollAccumPx: 0,
    duoCompletedTransitions: 0,
  };
  publishFromActive();
}

export function isPeoplePhotoBrowseRequired(
  userId: string | null | undefined,
): boolean {
  if (!userId || !active || active.userId !== userId) return false;
  return active.required;
}

/**
 * When eligibility becomes eligible, clear required.
 * Losing the last qualifying photo restores ineligibility but does not
 * immediately re-require — browsing must trigger again.
 */
export function syncPeoplePhotoBrowseGateWithEligibility(userId: string): void {
  if (!userId) return;
  const eligibility = resolveViewerPhotoEligibility(userId);
  if (eligibility === "eligible") {
    if (active?.userId === userId && active.required) {
      active.required = false;
      active.scrollAccumPx = 0;
      active.duoCompletedTransitions = 0;
      publishFromActive();
    } else if (active?.userId === userId) {
      active.scrollAccumPx = 0;
      active.duoCompletedTransitions = 0;
    }
    return;
  }
  if (active?.userId !== userId) {
    ensureRecord(userId);
    publishFromActive();
  }
}

function activateRequired(record: GateRecord): boolean {
  if (record.required) return false;
  if (!isConfirmedNoPhoto(record.userId)) return false;
  record.required = true;
  publishFromActive();
  return true;
}

/**
 * Pure helper for tests — accumulate scroll and decide activation.
 * Does not read eligibility.
 */
export function accumulateDiscoverBrowseScroll(args: {
  scrollAccumPx: number;
  deltaPx: number;
  viewportHeightPx: number;
  viewportRatio?: number;
}): { scrollAccumPx: number; shouldActivate: boolean } {
  const ratio = args.viewportRatio ?? PEOPLE_PHOTO_BROWSE_DISCOVER_VIEWPORT_RATIO;
  const viewport = Math.max(0, args.viewportHeightPx);
  const delta = Math.max(0, args.deltaPx);
  const next = args.scrollAccumPx + delta;
  const threshold = viewport * ratio;
  return {
    scrollAccumPx: next,
    shouldActivate: viewport > 0 && next >= threshold,
  };
}

/**
 * Record meaningful Discover user scroll. Call only from user onScroll paths
 * (not programmatic restore). Returns true when requirement newly activates.
 * Scroll accumulation alone does not notify subscribers.
 */
export function noteDiscoverBrowseScroll(args: {
  userId: string | null | undefined;
  deltaPx: number;
  viewportHeightPx: number;
  allow: boolean;
}): boolean {
  const userId = args.userId?.trim();
  if (!userId || !args.allow) return false;
  if (args.deltaPx <= 0 || args.viewportHeightPx <= 0) return false;
  if (!isConfirmedNoPhoto(userId)) return false;

  const record = ensureRecord(userId);
  // Ensure published viewer matches internal record without flipping required.
  if (published.userId !== record.userId || published.required !== record.required) {
    publishFromActive();
  }
  if (record.required) return false;

  const { scrollAccumPx, shouldActivate } = accumulateDiscoverBrowseScroll({
    scrollAccumPx: record.scrollAccumPx,
    deltaPx: args.deltaPx,
    viewportHeightPx: args.viewportHeightPx,
  });
  record.scrollAccumPx = scrollAccumPx;
  if (!shouldActivate) return false;
  return activateRequired(record);
}

/**
 * Track cumulative downward scroll from a scroller element.
 * Always advances `lastScrollTopRef` (including restore / reverse scroll)
 * so the next user delta is measured from the true position.
 */
export function noteDiscoverBrowseScrollFromScroller(args: {
  userId: string | null | undefined;
  scroller: HTMLElement;
  lastScrollTopRef: { current: number };
  allow: boolean;
}): boolean {
  const top = args.scroller.scrollTop;
  const delta = top - args.lastScrollTopRef.current;
  args.lastScrollTopRef.current = top;
  if (!args.allow || delta <= 0) return false;
  return noteDiscoverBrowseScroll({
    userId: args.userId,
    deltaPx: delta,
    viewportHeightPx: args.scroller.clientHeight,
    allow: true,
  });
}

/**
 * Record a completed Duo card ownership change (settled index commit).
 * Returns true when requirement newly activates.
 * Intermediate transition counts do not notify subscribers.
 */
export function noteDuoCompletedCardTransition(
  userId: string | null | undefined,
): boolean {
  const id = userId?.trim();
  if (!id) return false;
  if (!isConfirmedNoPhoto(id)) return false;

  const record = ensureRecord(id);
  if (published.userId !== record.userId || published.required !== record.required) {
    publishFromActive();
  }
  if (record.required) return false;

  record.duoCompletedTransitions += 1;
  if (
    record.duoCompletedTransitions < PEOPLE_PHOTO_BROWSE_DUO_COMPLETED_TRANSITIONS
  ) {
    return false;
  }
  return activateRequired(record);
}

/** Clear runtime latch (account cleanup / tests). */
export function clearPeoplePhotoBrowseGate(): void {
  active = null;
  publishFromActive();
}

/** Test helper — force required without scroll/duo. */
export function forcePeoplePhotoBrowseRequiredForTests(userId: string): void {
  const record = ensureRecord(userId);
  record.required = true;
  publishFromActive();
}

/** Test helper — internal counters (not published to React). */
export function getPeoplePhotoBrowseGateInternalCountersForTests(): {
  scrollAccumPx: number;
  duoCompletedTransitions: number;
} {
  if (!active) {
    return { scrollAccumPx: 0, duoCompletedTransitions: 0 };
  }
  return {
    scrollAccumPx: active.scrollAccumPx,
    duoCompletedTransitions: active.duoCompletedTransitions,
  };
}
