import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PROGRESSIVE_FEED_PREFETCH_PX,
  isPaneNearScrollEnd,
  isSentinelNearScrollViewport,
  paneRemainingScrollDistance,
} from "./progressiveFeedNearEnd";

describe("pane-relative near-end measurement", () => {
  it("uses the owning pane bottom instead of the window height", () => {
    expect(
      isSentinelNearScrollViewport({
        sentinelTop: 780,
        sentinelBottom: 800,
        viewportTop: 80,
        viewportBottom: 720,
        lookaheadPx: PROGRESSIVE_FEED_PREFETCH_PX,
      }),
    ).toBe(true);
    expect(
      isSentinelNearScrollViewport({
        sentinelTop: 1400,
        sentinelBottom: 1420,
        viewportTop: 80,
        viewportBottom: 720,
        lookaheadPx: PROGRESSIVE_FEED_PREFETCH_PX,
      }),
    ).toBe(false);
  });

  it("keeps window-scrolled lookahead when no pane is provided", () => {
    expect(
      isSentinelNearScrollViewport({
        sentinelTop: 900,
        sentinelBottom: 920,
        viewportTop: 0,
        viewportBottom: 800,
        lookaheadPx: PROGRESSIVE_FEED_PREFETCH_PX,
      }),
    ).toBe(true);
  });

  it("measures remaining distance from the pane scroller", () => {
    const scroller = { scrollHeight: 2400, scrollTop: 1600, clientHeight: 700 };
    expect(paneRemainingScrollDistance(scroller)).toBe(100);
    expect(isPaneNearScrollEnd(scroller, 600)).toBe(true);
    expect(
      isPaneNearScrollEnd(
        { scrollHeight: 2400, scrollTop: 200, clientHeight: 700 },
        600,
      ),
    ).toBe(false);
  });

  it("ProgressiveFeed no longer writes unused near-end React state", () => {
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8",
    );
    expect(feed).not.toContain("setNearEnd");
    expect(feed).toContain("isSentinelNearScrollViewport");
    expect(feed).toContain("scrollRootRef?.current ?? null");
    expect(feed).toContain("rearmNearEndObserver");
    expect(feed).toContain("isPaneNearScrollEnd(scroller, lookahead)");
  });
});
