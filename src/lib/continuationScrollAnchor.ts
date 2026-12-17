/**
 * Front-prune compensation for the retained scroller.
 *
 * The reader stays at the same distance from the pre-append boundary.
 * Only the removed prefix is subtracted. New posts occupy the loading region.
 * A browser clamp that pins a footer reader to the new maximum is replaced
 * once. An adjustment that already landed on that position is not repeated.
 */
export function continuationScrollAdjustment(input: {
  scrollY: number;
  removedHeight: number;
  scrollYAfterCommit: number;
  maxScrollAfterCommit: number;
}): number | null {
  if (input.removedHeight <= 0) return null;
  const uncapped = Math.max(0, input.scrollY - input.removedHeight);
  const target = Math.min(Math.max(0, input.maxScrollAfterCommit), uncapped);
  if (Math.abs(target - input.scrollYAfterCommit) <= 1) return null;
  return target;
}

/**
 * How much of the second continuation skeleton sits past the scrollport.
 * The skeleton keeps its natural height. This only shortens the scrollable
 * overflow, so the screen edge cuts it instead of the card ending early.
 * About 60 percent remains in the scrollable range. The visible share still
 * depends on the viewport.
 */
export function continuationSkeletonTailPx(fullHeightPx: number): number {
  if (fullHeightPx <= 0) return 0;
  const inScroll = Math.round(fullHeightPx * 0.6);
  return Math.max(0, Math.round(fullHeightPx) - inScroll);
}
