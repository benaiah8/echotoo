/**
 * Plans-only mounted window. Does not change shared deck ordering or pruning.
 * Photo and Echo estimates match the reserved media boxes; measured
 * offsetHeight replaces them and already includes padding and the row border.
 */
import { partitionOpportunityIdsUnseenFirst } from "./peoplePairUpSeenHistory";

export const PLANS_MOUNT_CEILING = 8;
export const PLANS_MOUNT_VISIBLE_CEILING = 10;
export const PLANS_INFO_ESTIMATE_PX = 128;
export const PLANS_CARD_PAD_Y_PX = 40;
export const PLANS_PHOTO_MAX_W_PX = 416;
export const PLANS_OVERSCAN_BEHIND_VIEWPORTS = 1;
export const PLANS_OVERSCAN_AHEAD_VIEWPORTS = 2;
export const PLANS_SHRINK_HYSTERESIS_VIEWPORTS = 1.5;
export const PLANS_ANCHOR_MIN_PX = 1;

export type PlanCardKind = "photo" | "echo";

export type PlanHeightEntry = { height: number; width: number };

export type PlanMountRange = { start: number; end: number; overage: number };

export function estimatePlanCardHeight(options: {
  kind: PlanCardKind;
  contentWidth: number;
  viewportHeight: number;
}): number {
  const width = Math.max(
    1,
    Math.min(options.contentWidth, PLANS_PHOTO_MAX_W_PX)
  );
  const photo = width * (5 / 4);
  const echoFloor = Math.min(220, options.contentWidth * 0.52);
  const echo = Math.max(
    echoFloor,
    Math.min(photo, Math.max(1, options.viewportHeight) * 0.36)
  );
  const media = options.kind === "photo" ? photo : echo;
  return Math.round(media + PLANS_CARD_PAD_Y_PX + PLANS_INFO_ESTIMATE_PX);
}

/** Fresh list: unseen first. Established list: keep order and append new ids. */
export function stabilizePlanOrder(
  previous: readonly string[],
  serverOrder: readonly string[],
  seenIds: ReadonlySet<string>
): string[] {
  const incoming: string[] = [];
  const seenIncoming = new Set<string>();
  for (const id of serverOrder) {
    if (!id || seenIncoming.has(id)) continue;
    seenIncoming.add(id);
    incoming.push(id);
  }
  if (previous.length === 0) {
    return partitionOpportunityIdsUnseenFirst(incoming, seenIds);
  }
  const eligible = new Set(incoming);
  const kept = previous.filter((id) => eligible.has(id));
  const have = new Set(kept);
  const appended = incoming.filter((id) => !have.has(id));
  return [...kept, ...appended];
}

export function rememberPlanHeight(
  cache: Map<string, PlanHeightEntry>,
  id: string,
  height: number,
  width: number
): boolean {
  if (!id || !Number.isFinite(height) || height <= 0) return false;
  const rounded = Math.round(height);
  const prev = cache.get(id);
  if (
    prev &&
    prev.height === rounded &&
    Math.abs(prev.width - width) <= 2
  ) {
    return false;
  }
  cache.set(id, { height: rounded, width });
  return true;
}

export function invalidatePlanHeightsForWidth(
  cache: Map<string, PlanHeightEntry>,
  width: number
): number {
  let dropped = 0;
  for (const [id, entry] of cache) {
    if (Math.abs(entry.width - width) > 2) {
      cache.delete(id);
      dropped += 1;
    }
  }
  return dropped;
}

export function planSpacerHeights(
  heights: readonly number[],
  start: number,
  end: number
): { top: number; bottom: number } {
  let top = 0;
  for (let i = 0; i < start && i < heights.length; i += 1) top += heights[i] ?? 0;
  let bottom = 0;
  for (let i = Math.max(end, 0); i < heights.length; i += 1) {
    bottom += heights[i] ?? 0;
  }
  return { top, bottom };
}

export function planScrollCompensation(
  previousTopSpacer: number,
  nextTopSpacer: number,
  aboveViewportGrowth: number
): number {
  const delta = nextTopSpacer - previousTopSpacer + aboveViewportGrowth;
  return Math.abs(delta) < PLANS_ANCHOR_MIN_PX ? 0 : delta;
}

/**
 * Scroll correction for a real height change above the anchor.
 * A window shift keeps these heights, so it returns 0.
 * Indexes that did not exist in the previous list are ignored.
 */
export function planAnchorScrollDelta(
  previousHeights: readonly number[] | null,
  nextHeights: readonly number[],
  anchorIndex: number
): number {
  if (!previousHeights) return 0;
  const limit = Math.min(
    Math.max(0, anchorIndex),
    previousHeights.length,
    nextHeights.length
  );
  let delta = 0;
  for (let i = 0; i < limit; i += 1) {
    delta += (nextHeights[i] ?? 0) - (previousHeights[i] ?? 0);
  }
  return Math.abs(delta) < PLANS_ANCHOR_MIN_PX ? 0 : delta;
}

export function applyPlanScrollAnchor(
  root: { scrollTop: number },
  delta: number
): number {
  const applied = Math.abs(delta) < PLANS_ANCHOR_MIN_PX ? 0 : delta;
  if (applied !== 0) root.scrollTop += applied;
  return applied;
}

function prefixSums(heights: readonly number[]): number[] {
  const sums = new Array<number>(heights.length + 1);
  sums[0] = 0;
  for (let i = 0; i < heights.length; i += 1) {
    sums[i + 1] = sums[i]! + (heights[i] ?? 0);
  }
  return sums;
}

function indexAtOffset(sums: readonly number[], offset: number): number {
  const count = sums.length - 1;
  if (count <= 0) return 0;
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sums[mid + 1]! <= offset) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(lo, count - 1);
}

/**
 * Pixel overscan around the viewport, expanded by scroll velocity.
 * Visible indexes are kept even when that exceeds the ceiling.
 */
export function selectPlanMountRange(options: {
  heights: readonly number[];
  scrollTop: number;
  viewportHeight: number;
  velocityPx?: number;
  visibleIndexes?: readonly number[];
  focusIndex?: number;
  previous?: { start: number; end: number } | null;
  ceiling?: number;
  visibleCeiling?: number;
}): PlanMountRange {
  const count = options.heights.length;
  if (count === 0) return { start: 0, end: 0, overage: 0 };
  const viewport = Math.max(1, options.viewportHeight);
  const velocity = options.velocityPx ?? 0;
  const behind =
    viewport * PLANS_OVERSCAN_BEHIND_VIEWPORTS + Math.max(0, -velocity);
  const ahead =
    viewport * PLANS_OVERSCAN_AHEAD_VIEWPORTS + Math.max(0, velocity);
  const sums = prefixSums(options.heights);
  const bandTop = options.scrollTop - behind;
  const bandBottom = options.scrollTop + viewport + ahead;
  let start = indexAtOffset(sums, Math.max(0, bandTop));
  let end = indexAtOffset(sums, Math.max(0, bandBottom)) + 1;
  const focus = options.focusIndex ?? -1;
  if (focus >= 0 && focus < count) {
    start = Math.min(start, focus);
    end = Math.max(end, focus + 1);
  }
  for (const index of options.visibleIndexes ?? []) {
    if (index < 0 || index >= count) continue;
    start = Math.min(start, index);
    end = Math.max(end, index + 1);
  }
  start = Math.max(0, Math.min(start, count));
  end = Math.max(start, Math.min(end, count));

  const previous = options.previous;
  if (previous && viewport > 0) {
    const hysteresis = viewport * PLANS_SHRINK_HYSTERESIS_VIEWPORTS;
    if (start > previous.start) {
      const oldBottom = sums[Math.min(previous.start + 1, count)] ?? 0;
      if (oldBottom > options.scrollTop - hysteresis) start = previous.start;
    }
    if (end < previous.end) {
      const oldTop = sums[Math.min(previous.end - 1, count)] ?? 0;
      if (oldTop < options.scrollTop + viewport + hysteresis) end = previous.end;
    }
    start = Math.max(0, Math.min(start, count));
    end = Math.max(start, Math.min(end, count));
  }

  const ceiling = options.ceiling ?? PLANS_MOUNT_CEILING;
  const visible = new Set(
    (options.visibleIndexes ?? []).filter((index) => index >= 0 && index < count)
  );
  if (focus >= 0 && focus < count) visible.add(focus);
  const movingForward = velocity >= 0;
  const cap = velocity === 0 ? ceiling : Number.POSITIVE_INFINITY;
  while (end - start > cap) {
    const startVisible = visible.has(start);
    const endVisible = visible.has(end - 1);
    if (movingForward && !startVisible) {
      start += 1;
      continue;
    }
    if (!movingForward && !endVisible) {
      end -= 1;
      continue;
    }
    if (!endVisible) {
      end -= 1;
      continue;
    }
    if (!startVisible) {
      start += 1;
      continue;
    }
    break;
  }

  const mounted = end - start;
  const visibleCeiling = options.visibleCeiling ?? PLANS_MOUNT_VISIBLE_CEILING;
  const overage = Math.max(0, mounted - visibleCeiling);
  return { start, end, overage };
}
