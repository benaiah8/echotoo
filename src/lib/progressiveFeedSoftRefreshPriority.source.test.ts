/**
 * R1A.1 wiring: observer/rearm use soft-priority helpers; abandon after hard guards.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("progressiveFeedSoftRefreshPriority source (R1A.1)", () => {
  const feed = read("src/components/ProgressiveFeed.tsx");
  const helper = read("src/lib/progressiveFeedSoftRefreshPriority.ts");
  const softSrc = read(
    "src/lib/progressiveFeedSoftRefreshPagination.source.test.ts"
  );
  const home = read("src/pages/HomePage.tsx");
  const ownProfile = read("src/sections/profile/OwnProfilePostsSection.tsx");
  const otherProfile = read(
    "src/sections/profile/OtherProfilePostsSection.tsx"
  );
  const footer = read("src/lib/progressiveFeedPaginationFooter.ts");

  it("1. ProgressiveFeed imports R1A.1 eligibility helpers", () => {
    expect(feed).toContain(
      'from "../lib/progressiveFeedSoftRefreshPriority"'
    );
    expect(feed).toContain("canProgressiveFeedObserverLoadMore");
    expect(feed).toContain("canProgressiveFeedRearmNearEnd");
  });

  it("2. IO canLoad no longer gates on softRefreshInFlight", () => {
    const ioAt = feed.indexOf("Use loadingRef only — isLoadingMore state");
    expect(ioAt).toBeGreaterThan(-1);
    const block = feed.slice(ioAt, ioAt + 900);
    expect(block).toContain("canProgressiveFeedObserverLoadMore");
    const callAt = block.indexOf("canProgressiveFeedObserverLoadMore({");
    expect(callAt).toBeGreaterThan(-1);
    const callEnd = block.indexOf("})", callAt);
    const callArgs = block.slice(callAt, callEnd + 2);
    expect(callArgs).not.toContain("softRefresh");
    // Soft is still reported for diagnostics, not as a canLoad input.
    expect(block).toContain("softRefresh");
    expect(helper).toContain("Soft in-flight is intentionally absent");
    expect(helper).not.toContain(
      "softRefreshInFlight: boolean;\n  intersecting"
    );
  });

  it("3. rearmNearEndObserver no longer early-returns on soft refresh", () => {
    const rearmAt = feed.indexOf("const rearmNearEndObserver = useCallback");
    expect(rearmAt).toBeGreaterThan(-1);
    const rearmFn = feed.slice(rearmAt, rearmAt + 1200);
    expect(rearmFn).toContain("canProgressiveFeedRearmNearEnd");
    expect(rearmFn).not.toMatch(
      /if \(softRefreshInFlightRef\.current\) return;/
    );
  });

  it("4. loadMore abandons soft only after hard guards (before in-flight mark)", () => {
    const loadMoreAt = feed.indexOf("const loadMore = useCallback(async");
    expect(loadMoreAt).toBeGreaterThan(-1);
    const loadMoreEnd = feed.indexOf("const loadWithRetry", loadMoreAt);
    expect(loadMoreEnd).toBeGreaterThan(loadMoreAt);
    const loadMore = feed.slice(loadMoreAt, loadMoreEnd);
    const noGrowthAt = loadMore.indexOf("noGrowthBlockedRef.current");
    const abandonAt = loadMore.indexOf("abandonSoftRefreshForPagination()");
    const markAt = loadMore.indexOf("claimInFlightOffset(");
    expect(noGrowthAt).toBeGreaterThan(-1);
    expect(abandonAt).toBeGreaterThan(-1);
    expect(markAt).toBeGreaterThan(-1);
    expect(abandonAt).toBeGreaterThan(noGrowthAt);
    expect(markAt).toBeGreaterThan(abandonAt);
    // First soft handling in loadMore is abandon after guards — not an early return.
    expect(loadMore.indexOf("abandonSoftRefreshForPagination()")).toBe(
      abandonAt
    );
  });

  it("5. logical abandon still does not cancel offset-0", () => {
    const abandonFnAt = feed.indexOf(
      "const abandonSoftRefreshForPagination = useCallback"
    );
    const abandonFn = feed.slice(abandonFnAt, abandonFnAt + 700);
    expect(abandonFn).toContain("softRefreshInFlightRef.current = false");
    expect(abandonFn).toContain("loadGenerationRef.current += 1");
    expect(abandonFn).not.toContain("cancelInFlightLoadItems");
  });

  it("6. late soft success remains generation-gated", () => {
    expect(feed).toContain("loadGenerationStillOwns");
    expect(softSrc).toContain("late soft response cannot commit");
  });

  it("7. Default All still skips optional mount head-replace", () => {
    expect(feed).toContain("skipOffsetZeroHeadReplace");
    expect(home).toContain("skipOffsetZeroHeadReplace={browseIsTrueDefaultAll}");
  });

  it("8. Home filtered / PTR / Profile soft contracts remain", () => {
    expect(home).toContain("backgroundRevalidateOnMount={!browseIsTrueDefaultAll}");
    expect(ownProfile).toContain("backgroundRevalidateOnMount");
    expect(otherProfile).toContain("backgroundRevalidateOnMount");
    expect(feed).toContain("abandonSoftRefreshForPagination");
  });

  it("9. P0 sentinel attach and H2 footer remain intact", () => {
    expect(feed).toContain("bindSentinelNode");
    expect(feed).toContain("sentinelEpoch");
    expect(feed).toContain("shouldShowProgressiveFeedPaginationFooter");
    expect(feed).toContain("setNoGrowthBlockedState(true)");
    expect(footer).toContain("expectingPage");
  });

  it("10. helper documents soft is omitted from eligibility", () => {
    expect(helper).toContain("Soft in-flight is intentionally absent");
    expect(helper).toContain("canProgressiveFeedObserverLoadMore");
    expect(helper).toContain("canProgressiveFeedRearmNearEnd");
  });
});
