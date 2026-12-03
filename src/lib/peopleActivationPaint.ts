/**
 * N1b: schedule noncritical People activation work after the first paint opportunity.
 * Reuses the BottomTab double-rAF paint-ack pattern — not a delay or poll.
 */

import { scheduleBottomTabNavPaintAck } from "./bottomTabNavTransition";

type Raf = (cb: FrameRequestCallback) => number;
type Caf = (id: number) => void;

/**
 * Run `work` after two animation frames (post-commit paint).
 * Returns a cancel function. If `isStillCurrent` is provided and returns false
 * when the ack fires, work is skipped (e.g. People hidden again).
 */
export function scheduleAfterPeopleFirstPaint(
  work: () => void,
  opts?: {
    isStillCurrent?: () => boolean;
    raf?: Raf;
    caf?: Caf;
  }
): () => void {
  return scheduleBottomTabNavPaintAck(() => {
    if (opts?.isStillCurrent && !opts.isStillCurrent()) return;
    work();
  }, opts);
}
