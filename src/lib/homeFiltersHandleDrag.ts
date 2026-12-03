/** Downward distance that closes the Home filters sheet from its handle. */
export const FILTERS_HANDLE_COMMIT_PX = 76;

const MIN_FLICK_DY_PX = 28;
const FLICK_PX_PER_MS = 0.85;

export type FiltersHandleDragDecision = "ignore" | "snap" | "dismiss";

/**
 * Downward handle gesture only. Upward and horizontal-led drags do not dismiss.
 * A short downward drag snaps back. A long drag or a downward flick dismisses.
 */
export function decideFiltersHandleDrag(input: {
  dx: number;
  dy: number;
  elapsedMs: number;
}): FiltersHandleDragDecision {
  const { dx, dy } = input;
  if (dy <= 0 || Math.abs(dx) > dy) return "ignore";
  const elapsed = Math.max(input.elapsedMs, 1);
  const velocity = dy / elapsed;
  if (dy >= FILTERS_HANDLE_COMMIT_PX) return "dismiss";
  if (dy >= MIN_FLICK_DY_PX && velocity >= FLICK_PX_PER_MS) return "dismiss";
  if (dy < 8) return "ignore";
  return "snap";
}
