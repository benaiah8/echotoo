/**
 * List-media track math for scrolling Post cards.
 * Informed by the People photo-track axis lock, without People wrap or gallery semantics.
 */

/** Direction lock before horizontal ownership. */
export const LIST_MEDIA_TRACK_AXIS_LOCK_PX = 10;
/** Settle transition duration — aligned with the working People photo track. */
export const LIST_MEDIA_TRACK_SETTLE_MS = 220;
/** Fallback after transitionend should have fired. */
export const LIST_MEDIA_TRACK_SETTLE_FALLBACK_MS =
  LIST_MEDIA_TRACK_SETTLE_MS + 80;

export type ListMediaTrackAxis = "undecided" | "horizontal" | "vertical";
export type ListMediaTrackSnap = "prev" | "next" | "stay";
export type ListMediaTrackWrap = "none" | "rewind" | "loop";
export type ListMediaTrackPhase =
  | "idle"
  | "pending"
  | "dragging"
  | "settling";

export function resolveListMediaTrackAxis(
  dx: number,
  dy: number,
  lockPx: number = LIST_MEDIA_TRACK_AXIS_LOCK_PX,
): ListMediaTrackAxis {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < lockPx && ay < lockPx) return "undecided";
  return ax > ay ? "horizontal" : "vertical";
}

export function listMediaTrackNeighborIndices(
  currentIndex: number,
  count: number,
  wrap: ListMediaTrackWrap,
): { prev: number | null; current: number; next: number | null } {
  if (count <= 0) return { prev: null, current: 0, next: null };
  const current = Math.max(0, Math.min(count - 1, currentIndex));
  if (count === 1 || wrap === "none") {
    return {
      prev: current > 0 ? current - 1 : null,
      current,
      next: current < count - 1 ? current + 1 : null,
    };
  }
  return {
    prev: (current - 1 + count) % count,
    current,
    next: (current + 1) % count,
  };
}

export function listMediaTrackTranslatePx(params: {
  slotWidthPx: number;
  dragPx: number;
}): number {
  return -params.slotWidthPx + params.dragPx;
}

export function clampListMediaTrackDragPx(params: {
  dragPx: number;
  slotWidthPx: number;
  hasPrev: boolean;
  hasNext: boolean;
}): number {
  const width = Math.max(0, params.slotWidthPx);
  let next = params.dragPx;
  if (!params.hasPrev) next = Math.min(0, next);
  if (!params.hasNext) next = Math.max(0, next);
  if (width > 0) {
    next = Math.max(-width, Math.min(width, next));
  }
  return next;
}

export function resolveListMediaTrackSnap(params: {
  dragPx: number;
  dy: number;
  axis: ListMediaTrackAxis;
  thresholdPx: number;
  hasPrev: boolean;
  hasNext: boolean;
}): ListMediaTrackSnap {
  if (params.axis !== "horizontal") return "stay";
  const ax = Math.abs(params.dragPx);
  const ay = Math.abs(params.dy);
  if (ax <= ay) return "stay";
  if (ax < params.thresholdPx) return "stay";
  if (params.dragPx < 0) return params.hasNext ? "next" : "stay";
  return params.hasPrev ? "prev" : "stay";
}

export function commitListMediaTrackIndex(params: {
  currentIndex: number;
  count: number;
  snap: ListMediaTrackSnap;
  wrap: ListMediaTrackWrap;
}): number {
  if (params.count <= 0 || params.snap === "stay") {
    return Math.max(
      0,
      Math.min(Math.max(0, params.count - 1), params.currentIndex),
    );
  }
  const neighbors = listMediaTrackNeighborIndices(
    params.currentIndex,
    params.count,
    params.wrap,
  );
  if (params.snap === "next") {
    return neighbors.next ?? neighbors.current;
  }
  return neighbors.prev ?? neighbors.current;
}

export function nextListMediaAutoplayIndex(params: {
  currentIndex: number;
  count: number;
  wrap: ListMediaTrackWrap;
}): number {
  if (params.count <= 1) return 0;
  const current = Math.max(0, Math.min(params.count - 1, params.currentIndex));
  if (params.wrap === "none") {
    return current < params.count - 1 ? current + 1 : current;
  }
  if (params.wrap === "rewind" && current === params.count - 1) {
    return 0;
  }
  return (current + 1) % params.count;
}
