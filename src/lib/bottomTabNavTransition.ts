/**
 * Lightweight BottomTab navigation transition helpers.
 * Visual acknowledgment after a destination commit has a chance to paint —
 * not verified screen data readiness.
 */

export const BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS = 1200;

type Raf = (cb: FrameRequestCallback) => number;
type Caf = (id: number) => void;

/**
 * Schedule a callback after two animation frames (post-commit paint opportunity).
 * Returns a cancel function.
 */
export function scheduleBottomTabNavPaintAck(
  onAck: () => void,
  opts?: { raf?: Raf; caf?: Caf }
): () => void {
  const raf = opts?.raf ?? requestAnimationFrame.bind(window);
  const caf = opts?.caf ?? cancelAnimationFrame.bind(window);
  let innerId: number | null = null;
  let settled = false;
  let cancelled = false;

  const outerId = raf(() => {
    if (cancelled) return;
    innerId = raf(() => {
      if (cancelled) return;
      settled = true;
      onAck();
    });
  });

  return () => {
    if (settled || cancelled) return;
    cancelled = true;
    caf(outerId);
    if (innerId != null) caf(innerId);
  };
}
