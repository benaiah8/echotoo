/**
 * Near-end measurement against the owning scroll surface.
 * Window bounds remain the fallback for document-scrolled feeds.
 */

export const PROGRESSIVE_FEED_PREFETCH_PX = 600;

export function isSentinelNearScrollViewport(args: {
  sentinelTop: number;
  sentinelBottom: number;
  viewportTop: number;
  viewportBottom: number;
  lookaheadPx: number;
}): boolean {
  return (
    args.sentinelTop < args.viewportBottom + args.lookaheadPx &&
    args.sentinelBottom > args.viewportTop
  );
}

export function paneRemainingScrollDistance(scroller: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): number {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
}

export function isPaneNearScrollEnd(
  scroller: {
    scrollHeight: number;
    scrollTop: number;
    clientHeight: number;
  },
  lookaheadPx: number,
): boolean {
  return paneRemainingScrollDistance(scroller) <= lookaheadPx;
}
