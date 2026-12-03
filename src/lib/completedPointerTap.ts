/**
 * T1: Shared completed-pointer-tap utility (opt-in, per-control).
 * Pointer-up commits; click remains for keyboard/AT; time-bounded dedupe
 * avoids pointer-up + synthetic click double-fire. No document listeners.
 */

/** Default max finger movement (px) still treated as a tap, not a drag. */
export const DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX = 12;

/** Default window to ignore synthetic click after a pointer-up commit. */
export const DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS = 500;

export type CompletedPointerTapOrigin<TControlId = unknown> = {
  controlId: TControlId;
  x: number;
  y: number;
  pointerId: number;
};

/**
 * Whether a pointer-up should commit the control's action.
 * Does not perform the action. Caller must not act on pointer-down alone.
 */
export function shouldCommitCompletedPointerTap<TControlId>(options: {
  button: number;
  origin: CompletedPointerTapOrigin<TControlId> | null;
  controlId: TControlId;
  clientX: number;
  clientY: number;
  pointerId: number;
  moveThresholdPx?: number;
}): boolean {
  if (options.button !== 0) return false;
  const origin = options.origin;
  if (!origin) return false;
  if (origin.controlId !== options.controlId) return false;
  if (origin.pointerId !== options.pointerId) return false;
  const dx = options.clientX - origin.x;
  const dy = options.clientY - origin.y;
  const limit =
    typeof options.moveThresholdPx === "number" && options.moveThresholdPx > 0
      ? options.moveThresholdPx
      : DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX;
  return dx * dx + dy * dy <= limit * limit;
}

/**
 * Whether a click should be ignored because a pointer-up already committed.
 * Keyboard/AT clicks pass when `lastPointerCommitMs <= 0`.
 * Dedupe state must stay per-control (caller owns the timestamp).
 */
export function shouldIgnoreClickAfterCompletedPointerTap(
  nowMs: number,
  lastPointerCommitMs: number,
  dedupeMs: number = DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS
): boolean {
  if (lastPointerCommitMs <= 0) return false;
  return nowMs - lastPointerCommitMs < dedupeMs;
}

/**
 * Stop document momentum without changing scroll position.
 * Helps WebViews that otherwise suppress the first click after a fling.
 */
export function quietWindowScrollMomentum(): void {
  if (typeof window === "undefined") return;
  try {
    const x = window.scrollX;
    const y = window.scrollY;
    window.scrollTo(x, y);
  } catch {
    /* ignore */
  }
}
