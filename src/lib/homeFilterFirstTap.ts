/**
 * F1: Home filter first-tap helpers.
 * Pointer-up commits the tap; click remains for keyboard/AT; dedupe avoids
 * pointer-up + synthetic click double-toggle. Independent of BottomTab N1a state.
 * Implemented via shared completedPointerTap (T1) — behavior unchanged.
 */

import {
  DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS,
  DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX,
  shouldCommitCompletedPointerTap,
  shouldIgnoreClickAfterCompletedPointerTap,
  quietWindowScrollMomentum,
} from "./completedPointerTap";

/** Max finger movement (px) still treated as a tap, not a drag. */
export const HOME_FILTER_TAP_MOVE_THRESHOLD_PX =
  DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX;

/** Ignore synthetic click shortly after a pointer-up filter toggle. */
export const HOME_FILTER_CLICK_DEDUPE_MS = DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS;

export type HomeFilterTriggerId = "main" | "compact";

export type HomeFilterPressOrigin = {
  trigger: HomeFilterTriggerId;
  x: number;
  y: number;
  pointerId: number;
};

export function shouldCommitHomeFilterPointerUp(options: {
  button: number;
  origin: HomeFilterPressOrigin | null;
  trigger: HomeFilterTriggerId;
  clientX: number;
  clientY: number;
  pointerId: number;
}): boolean {
  const origin = options.origin;
  return shouldCommitCompletedPointerTap({
    button: options.button,
    origin: origin
      ? {
          controlId: origin.trigger,
          x: origin.x,
          y: origin.y,
          pointerId: origin.pointerId,
        }
      : null,
    controlId: options.trigger,
    clientX: options.clientX,
    clientY: options.clientY,
    pointerId: options.pointerId,
    moveThresholdPx: HOME_FILTER_TAP_MOVE_THRESHOLD_PX,
  });
}

export function shouldIgnoreClickAfterHomeFilterPointer(
  nowMs: number,
  lastPointerTapMs: number
): boolean {
  return shouldIgnoreClickAfterCompletedPointerTap(
    nowMs,
    lastPointerTapMs,
    HOME_FILTER_CLICK_DEDUPE_MS
  );
}

/** Quiet Home window momentum so the completed filter tap is not eaten. */
export function quietHomeFilterScrollMomentum(): void {
  quietWindowScrollMomentum();
}
