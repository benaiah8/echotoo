/**
 * Front-prune compensation for the retained scroller.
 * A reader parked in the loading footer is not pulled back onto that footer.
 * A browser adjustment that already ran is not applied twice.
 */
export function continuationScrollAdjustment(input: {
  scrollY: number;
  clientHeight: number;
  scrollHeight: number;
  footerHeight: number;
  removedHeight: number;
  scrollYAfterCommit: number;
}): number | null {
  if (input.removedHeight <= 0) return null;
  const distanceFromBottom =
    input.scrollHeight - input.scrollY - input.clientHeight;
  if (distanceFromBottom <= input.footerHeight + 8) return null;
  if (Math.abs(input.scrollYAfterCommit - input.scrollY) > 1) return null;
  return Math.max(0, input.scrollY - input.removedHeight);
}

/** Layout height of the second continuation skeleton. The rest is not scrollable. */
export function continuationSkeletonClipPx(fullHeightPx: number): number {
  if (fullHeightPx <= 0) return 0;
  return Math.round(fullHeightPx * 0.6);
}
