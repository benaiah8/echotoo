/**
 * N1a: first-tap BottomTab navigation helpers.
 * Pointer-up commits the tap; click remains for keyboard/AT; dedupe avoids double nav.
 * Implemented via shared completedPointerTap (T1) — behavior unchanged.
 */

import {
  DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS,
  DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX,
  shouldCommitCompletedPointerTap,
  shouldIgnoreClickAfterCompletedPointerTap,
  quietWindowScrollMomentum as quietWindowScrollMomentumShared,
} from "./completedPointerTap";

/** Max finger movement (px) still treated as a tap, not a drag. */
export const BOTTOM_TAB_TAP_MOVE_THRESHOLD_PX =
  DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX;

/** Ignore synthetic click shortly after a pointer-up navigation. */
export const BOTTOM_TAB_CLICK_DEDUPE_MS = DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS;

export type BottomTabPressOrigin = {
  index: number;
  x: number;
  y: number;
  pointerId: number;
};

export function shouldCommitBottomTabPointerUp(options: {
  button: number;
  origin: BottomTabPressOrigin | null;
  tabIndex: number;
  clientX: number;
  clientY: number;
  pointerId: number;
}): boolean {
  const origin = options.origin;
  return shouldCommitCompletedPointerTap({
    button: options.button,
    origin: origin
      ? {
          controlId: origin.index,
          x: origin.x,
          y: origin.y,
          pointerId: origin.pointerId,
        }
      : null,
    controlId: options.tabIndex,
    clientX: options.clientX,
    clientY: options.clientY,
    pointerId: options.pointerId,
    moveThresholdPx: BOTTOM_TAB_TAP_MOVE_THRESHOLD_PX,
  });
}

export function shouldIgnoreClickAfterPointerNav(
  nowMs: number,
  lastPointerNavMs: number
): boolean {
  return shouldIgnoreClickAfterCompletedPointerTap(
    nowMs,
    lastPointerNavMs,
    BOTTOM_TAB_CLICK_DEDUPE_MS
  );
}

/** Re-export shared momentum quiet for BottomTab (same implementation). */
export function quietWindowScrollMomentum(): void {
  quietWindowScrollMomentumShared();
}
