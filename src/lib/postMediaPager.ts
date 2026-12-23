/**
 * Bounded native pager math for scrolling Post media.
 * Manual navigation only — no autoplay, rewind, or loop.
 */

export const POST_MEDIA_PAGER_SETTLE_MS = 80;
export const POST_MEDIA_PAGER_SNAP_EPSILON_PX = 3;

export function clampPostMediaPagerIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(index)));
}

export function postMediaPagerIndexFromScroll(params: {
  scrollLeft: number;
  pageWidth: number;
  count: number;
}): number {
  if (params.count <= 0 || params.pageWidth <= 0) return 0;
  return clampPostMediaPagerIndex(
    params.scrollLeft / params.pageWidth,
    params.count,
  );
}

export function postMediaPagerScrollLeft(index: number, pageWidth: number): number {
  return Math.max(0, index) * Math.max(0, pageWidth);
}

export function postMediaPagerIsSnapped(params: {
  scrollLeft: number;
  pageWidth: number;
  count: number;
}): boolean {
  if (params.pageWidth <= 0) return false;
  const index = postMediaPagerIndexFromScroll(params);
  return (
    Math.abs(params.scrollLeft - postMediaPagerScrollLeft(index, params.pageWidth)) <=
    POST_MEDIA_PAGER_SNAP_EPSILON_PX
  );
}

export function postMediaPagerShouldPrepare(params: {
  logicalIndex: number;
  activeIndex: number;
  hostVisible: boolean;
  nearViewport: boolean;
}): boolean {
  if (!params.hostVisible || !params.nearViewport) return false;
  return Math.abs(params.logicalIndex - params.activeIndex) <= 1;
}

/** Keep a slide admitted after it has been prepared so reverse paging does not remount. */
export function postMediaPagerShouldAdmitSlide(params: {
  prepare: boolean;
  active: boolean;
  alreadyAdmitted: boolean;
  releaseDistant?: boolean;
}): boolean {
  if (params.releaseDistant) {
    return params.prepare || params.active;
  }
  return params.prepare || params.active || params.alreadyAdmitted;
}

export function postMediaPagerVisibleIndexFromOverlap(params: {
  pagerLeft: number;
  pagerRight: number;
  slides: Array<{ left: number; right: number }>;
  count: number;
}): number {
  if (params.count <= 0 || params.slides.length === 0) return 0;
  let bestIndex = 0;
  let bestOverlap = Number.NEGATIVE_INFINITY;
  const limit = Math.min(params.count, params.slides.length);
  for (let i = 0; i < limit; i += 1) {
    const slide = params.slides[i];
    const overlap =
      Math.min(slide.right, params.pagerRight) -
      Math.max(slide.left, params.pagerLeft);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestIndex = i;
    }
  }
  return clampPostMediaPagerIndex(bestIndex, params.count);
}
