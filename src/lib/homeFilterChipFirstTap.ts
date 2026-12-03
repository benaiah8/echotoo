/**
 * T2: Home compact filter chip / Clear completed-tap helpers.
 * Uses shared completedPointerTap; independent of F1 overlay-open triggers.
 */

import {
  DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS,
  DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX,
  shouldCommitCompletedPointerTap,
  shouldIgnoreClickAfterCompletedPointerTap,
  quietWindowScrollMomentum,
  type CompletedPointerTapOrigin,
} from "./completedPointerTap";

export const HOME_FILTER_CHIP_TAP_MOVE_THRESHOLD_PX =
  DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX;

export const HOME_FILTER_CHIP_CLICK_DEDUPE_MS =
  DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS;

export const HOME_FILTER_CLEAR_CONTROL_ID = "clear" as const;

export type HomeFilterChipBarControlId =
  | `chip:${string}`
  | typeof HOME_FILTER_CLEAR_CONTROL_ID;

export type HomeFilterChipBarPressOrigin =
  CompletedPointerTapOrigin<HomeFilterChipBarControlId>;

export function homeFilterChipControlId(chipId: string): HomeFilterChipBarControlId {
  return `chip:${chipId}`;
}

export function shouldCommitHomeFilterChipPointerUp(options: {
  button: number;
  origin: HomeFilterChipBarPressOrigin | null;
  controlId: HomeFilterChipBarControlId;
  clientX: number;
  clientY: number;
  pointerId: number;
}): boolean {
  return shouldCommitCompletedPointerTap({
    ...options,
    moveThresholdPx: HOME_FILTER_CHIP_TAP_MOVE_THRESHOLD_PX,
  });
}

export function shouldIgnoreClickAfterHomeFilterChipPointer(
  nowMs: number,
  lastPointerCommitMs: number
): boolean {
  return shouldIgnoreClickAfterCompletedPointerTap(
    nowMs,
    lastPointerCommitMs,
    HOME_FILTER_CHIP_CLICK_DEDUPE_MS
  );
}

/** Quiet vertical window momentum; does not touch chip-track scrollLeft. */
export function quietHomeFilterChipScrollMomentum(): void {
  quietWindowScrollMomentum();
}
