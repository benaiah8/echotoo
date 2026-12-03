/**
 * F4: Home Filters opening-gesture ownership.
 *
 * Marks the pointer gesture that opened the overlay so a delayed compatibility
 * click (on the Filters control or retargeted onto the backdrop) cannot close it.
 *
 * Cleared when:
 * - that compatibility click is consumed
 * - a new pointerdown hits the dismiss backdrop (real dismiss gesture)
 * - the overlay closes for any reason
 *
 * Not time-bounded — avoids the late-click-after-dedupe-window toggle-close
 * race without swallowing later intentional taps for an arbitrary duration.
 */

let openGestureSeq = 0;
let activeOpenGestureId: number | null = null;

/** Arm ownership for the pointer gesture that is opening Filters. */
export function markHomeFiltersOpenGesture(): number {
  openGestureSeq += 1;
  activeOpenGestureId = openGestureSeq;
  return activeOpenGestureId;
}

export function clearHomeFiltersOpenGesture(): void {
  activeOpenGestureId = null;
}

export function hasHomeFiltersOpenGesture(): boolean {
  return activeOpenGestureId != null;
}

/**
 * Consume a pending opening-gesture compatibility click.
 * @returns true when the click belonged to the opening gesture (caller must ignore).
 */
export function consumeHomeFiltersOpenGestureClick(): boolean {
  if (activeOpenGestureId == null) return false;
  activeOpenGestureId = null;
  return true;
}

/**
 * Backdrop received a real new pointerdown — end opening-gesture protection so
 * the following click can dismiss. Opening-gesture retargeted clicks do not
 * fire pointerdown on the backdrop.
 */
export function noteHomeFiltersBackdropPointerDown(): void {
  activeOpenGestureId = null;
}

/** Test reset — not for production call sites. */
export function __resetHomeFiltersOpenGestureForTests(): void {
  activeOpenGestureId = null;
  openGestureSeq = 0;
}
