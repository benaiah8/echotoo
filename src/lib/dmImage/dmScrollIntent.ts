/** Meaningful movement before treating a gesture as intentional scroll-away. */
export const DM_USER_SCROLL_DELTA_PX = 8;

/** Ignore scroll events caused by programmatic pin/RO adjustments. */
export const DM_PROGRAMMATIC_SCROLL_IGNORE_MS = 120;

export function movementExceedsScrollIntent(
  deltaX: number,
  deltaY: number,
  thresholdPx: number = DM_USER_SCROLL_DELTA_PX
): boolean {
  return Math.abs(deltaY) >= thresholdPx || Math.abs(deltaX) >= thresholdPx * 2;
}

export function wheelExceedsScrollIntent(
  deltaY: number,
  thresholdPx: number = DM_USER_SCROLL_DELTA_PX
): boolean {
  return Math.abs(deltaY) >= thresholdPx;
}

export function shouldIgnoreProgrammaticScroll(
  nowMs: number,
  ignoreUntilMs: number
): boolean {
  return nowMs < ignoreUntilMs;
}
