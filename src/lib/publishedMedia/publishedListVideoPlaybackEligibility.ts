/**
 * V2B — event-driven published-list playback eligibility (player-local).
 * Live geometry + coordinator owner — not stale IO React flags alone.
 */

import { computeEffectiveIntersectionRatio } from "./listVideoVisibility";
import { PUBLISHED_LIST_VIDEO_ACTIVE_EXIT_RATIO } from "./listVideoVisibilityThresholds";
import {
  getPublishedListVideoOwnerId,
  publishedListVideoOwnerId,
  type PublishedListVideoOwnerId,
} from "./publishedListVideoCoordinator";

export type PublishedListPlaybackEligibilityReason =
  | "non-list"
  | "ok"
  | "document-hidden"
  | "inactive"
  | "owner-mismatch"
  | "offscreen"
  | "missing-owner-id";

export type PublishedListPlaybackEligibilityResult = {
  eligible: boolean;
  reason: PublishedListPlaybackEligibilityReason;
  effectiveRatio: number;
  expectedOwnerId: PublishedListVideoOwnerId | null;
  activeOwnerId: PublishedListVideoOwnerId | null;
};

/**
 * Live viewport effective ratio for a media surface root (or video box).
 * Matches list IO tall-video math via computeEffectiveIntersectionRatio.
 */
export function measurePublishedMediaViewportEffectiveRatio(
  el: Element | null | undefined,
  viewportHeight?: number,
): number {
  if (!el || typeof el.getBoundingClientRect !== "function") return 0;
  const rect = el.getBoundingClientRect();
  const rootH =
    typeof viewportHeight === "number" && viewportHeight > 0
      ? viewportHeight
      : typeof window !== "undefined"
        ? window.innerHeight
        : 0;
  if (!(rootH > 0) && !(rect.height > 0)) return 0;
  const rootHeight = rootH > 0 ? rootH : rect.height;
  const visibleTop = Math.max(0, rect.top);
  const visibleBottom = Math.min(rootHeight, rect.bottom);
  const visibleH = Math.max(0, visibleBottom - visibleTop);
  if (!(visibleH > 0)) return 0;
  return computeEffectiveIntersectionRatio({
    intersectionRect: {
      height: visibleH,
      width: rect.width,
      top: visibleTop,
      bottom: visibleBottom,
      left: rect.left,
      right: rect.right,
      x: rect.left,
      y: visibleTop,
      toJSON: () => ({}),
    } as DOMRectReadOnly,
    boundingClientRect: rect,
    rootBounds: {
      height: rootHeight,
      width: typeof window !== "undefined" ? window.innerWidth : rect.width,
      top: 0,
      bottom: rootHeight,
      left: 0,
      right: typeof window !== "undefined" ? window.innerWidth : rect.width,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRectReadOnly,
  });
}

export function evaluatePublishedListPlaybackEligibility(options: {
  /** When false, always eligible (Detail / fullscreen). */
  isListSurface: boolean;
  isActive: boolean;
  documentHidden: boolean;
  postId: string | null | undefined;
  mediaKey: string | null | undefined;
  /** Prefer surface root observed by list IO; fall back allowed by caller. */
  visibilityRoot: Element | null | undefined;
  /**
   * Live ratio must be ≥ this to stay audible (default ACTIVE_EXIT).
   * Fully offscreen (0) always fails.
   */
  minEffectiveRatio?: number;
  /** Inject for tests — defaults to coordinator getter. */
  getActiveOwnerId?: () => PublishedListVideoOwnerId | null;
  /** Inject for tests / SSR — defaults to window.innerHeight. */
  viewportHeight?: number;
}): PublishedListPlaybackEligibilityResult {
  const activeOwnerId = (options.getActiveOwnerId ?? getPublishedListVideoOwnerId)();
  const postId = typeof options.postId === "string" ? options.postId.trim() : "";
  const mediaKey =
    typeof options.mediaKey === "string" ? options.mediaKey.trim() : "";
  const expectedOwnerId =
    postId && mediaKey ? publishedListVideoOwnerId(postId, mediaKey) : null;

  if (!options.isListSurface) {
    return {
      eligible: true,
      reason: "non-list",
      effectiveRatio: 1,
      expectedOwnerId,
      activeOwnerId,
    };
  }

  if (options.documentHidden) {
    return {
      eligible: false,
      reason: "document-hidden",
      effectiveRatio: 0,
      expectedOwnerId,
      activeOwnerId,
    };
  }

  if (!options.isActive) {
    return {
      eligible: false,
      reason: "inactive",
      effectiveRatio: 0,
      expectedOwnerId,
      activeOwnerId,
    };
  }

  if (!expectedOwnerId) {
    return {
      eligible: false,
      reason: "missing-owner-id",
      effectiveRatio: 0,
      expectedOwnerId,
      activeOwnerId,
    };
  }

  if (activeOwnerId !== expectedOwnerId) {
    return {
      eligible: false,
      reason: "owner-mismatch",
      effectiveRatio: 0,
      expectedOwnerId,
      activeOwnerId,
    };
  }

  const minRatio =
    typeof options.minEffectiveRatio === "number" &&
    Number.isFinite(options.minEffectiveRatio)
      ? Math.max(0, Math.min(1, options.minEffectiveRatio))
      : PUBLISHED_LIST_VIDEO_ACTIVE_EXIT_RATIO;

  const effectiveRatio = measurePublishedMediaViewportEffectiveRatio(
    options.visibilityRoot,
    options.viewportHeight,
  );

  if (effectiveRatio < minRatio) {
    return {
      eligible: false,
      reason: "offscreen",
      effectiveRatio,
      expectedOwnerId,
      activeOwnerId,
    };
  }

  return {
    eligible: true,
    reason: "ok",
    effectiveRatio,
    expectedOwnerId,
    activeOwnerId,
  };
}
