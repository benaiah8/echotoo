/**
 * Offscreen Post shells use content-visibility. Geometry stays occupied by
 * a remembered intrinsic height after the first real layout. Never-seen items
 * use the 36rem fallback declared in CSS.
 *
 * A skipped offscreen shell reports the fallback as offsetHeight. Recording
 * that value would lock the wrong size, so only near-viewport items are
 * remembered, and later media layout can update the remembered height.
 */

export const FEED_ITEM_INTRINSIC_FALLBACK = "36rem";
export const FEED_ITEM_INTRINSIC_VAR = "--feed-item-intrinsic-height";

function feedItemIsNearViewport(el: HTMLElement): boolean {
  if (typeof window === "undefined") return el.offsetHeight > 0;
  const rect = el.getBoundingClientRect();
  if (!(rect.height > 0)) return false;
  const margin = window.innerHeight || 0;
  if (margin <= 0) return true;
  return rect.bottom >= -margin && rect.top <= window.innerHeight + margin;
}

export function rememberFeedItemIntrinsicHeight(el: HTMLElement): void {
  if (!feedItemIsNearViewport(el)) return;
  const height = el.offsetHeight;
  if (!(height > 0)) return;
  el.style.setProperty(FEED_ITEM_INTRINSIC_VAR, `${Math.round(height)}px`);
}

export function rememberVisibleFeedItemIntrinsicHeights(
  root: ParentNode | null,
): void {
  if (!root) return;
  const nodes = root.querySelectorAll(".feed-item-container > .feed-item");
  for (const node of nodes) {
    if (node instanceof HTMLElement) rememberFeedItemIntrinsicHeight(node);
  }
}

export function observeFeedItemIntrinsicHeights(
  root: ParentNode | null,
): () => void {
  if (!root || typeof ResizeObserver === "undefined") return () => {};
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement) {
        rememberFeedItemIntrinsicHeight(entry.target);
      }
    }
  });
  const nodes = root.querySelectorAll(".feed-item-container > .feed-item");
  for (const node of nodes) {
    if (node instanceof HTMLElement) observer.observe(node);
  }
  rememberVisibleFeedItemIntrinsicHeights(root);
  return () => observer.disconnect();
}
