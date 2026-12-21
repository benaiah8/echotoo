/**
 * P0: IntersectionObserver attaches after bootstrap; orphaned expecting settles.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("ProgressiveFeed observer attach after bootstrap (P0)", () => {
  const feed = read("src/components/ProgressiveFeed.tsx").replace(/\r\n/g, "\n");

  it("1. sentinel callback ref bumps sentinelEpoch on DOM attach", () => {
    expect(feed).toContain("const [sentinelEpoch, setSentinelEpoch]");
    expect(feed).toContain("bindSentinelNode");
    expect(feed).toContain("setSentinelEpoch((n) => n + 1)");
    expect(feed).toContain("ref={bindSentinelNode}");
  });

  it("2. IO effect depends on sentinelEpoch so stable hasMore still reattaches", () => {
    const effectAt = feed.indexOf(
      "sentinelEpoch re-runs attach when the sentinel DOM appears"
    );
    expect(effectAt).toBeGreaterThan(-1);
    const observeAt = feed.indexOf("observer.observe(observedEl)", effectAt);
    expect(observeAt).toBeGreaterThan(effectAt);
    const depsAt = feed.indexOf("sentinelEpoch,\n    logId,", effectAt);
    expect(depsAt).toBeGreaterThan(observeAt);
    const block = feed.slice(effectAt, depsAt + 40);
    expect(block).toContain("new IntersectionObserver");
  });

  it("3. IO effect still cleans up on hide / unmount / hasMore false", () => {
    expect(feed).toContain("IO disconnect: not visible");
    expect(feed).toContain("observerRef.current.disconnect()");
    expect(feed).toContain("observerRef.current = null");
    expect(feed).toMatch(
      /if \(!enableLazyLoading \|\| !sentinelRef\.current \|\| !hasMore\)/
    );
  });

  it("4. successful initial load clears orphaned expecting when not chaining", () => {
    const tryAt = feed.indexOf("const tryChainInitial = () => {");
    expect(tryAt).toBeGreaterThan(-1);
    const block = feed.slice(tryAt, tryAt + 900);
    expect(block).toContain("setExpectingPageLatch(true)");
    expect(block).toContain("loadMoreRef.current?.()");
    expect(block).toContain("setExpectingPageLatch(false)");
    expect(block).toContain("rearmNearEndObserver()");
  });

  it("5. chaining path renews expecting before follow-up loadMore", () => {
    const tryAt = feed.indexOf("const tryChainInitial = () => {");
    const block = feed.slice(tryAt, tryAt + 1200);
    const renewAt = block.indexOf(
      "// Keep/renew expecting — a real follow-up loadMore is starting."
    );
    expect(renewAt).toBeGreaterThan(-1);
    const after = block.slice(renewAt);
    expect(after.indexOf("setExpectingPageLatch(true)")).toBeGreaterThan(-1);
    expect(after.indexOf("loadMoreRef.current?.()")).toBeGreaterThan(
      after.indexOf("setExpectingPageLatch(true)")
    );
  });

  it("6. initial load failure clears expecting", () => {
    const failAt = feed.indexOf(
      "[ProgressiveFeed] Initial load failed:"
    );
    expect(failAt).toBeGreaterThan(-1);
    const block = feed.slice(failAt, failAt + 350);
    expect(block).toContain("setExpectingPageLatch(false)");
  });

  it("7. genuine empty first page clears expecting", () => {
    expect(feed).toContain("Genuine successful empty first page.");
    const emptyAt = feed.indexOf("Genuine successful empty first page.");
    const block = feed.slice(emptyAt, emptyAt + 200);
    expect(block).toContain("setExpectingPageLatch(false)");
  });

  it("8. sentinel carries a stable debug marker for QA", () => {
    expect(feed).toContain('data-pf-sentinel="1"');
  });

  it("9. does not add polling or always-on scroll listeners for attach", () => {
    expect(feed).not.toMatch(
      /sentinelEpoch[\s\S]{0,200}setInterval/
    );
    expect(feed).not.toMatch(
      /bindSentinelNode[\s\S]{0,300}addEventListener\(\s*["']scroll["']/
    );
  });

  it("10. R1A abandon and H2 footer helpers remain present", () => {
    expect(feed).toContain("abandonSoftRefreshForPagination");
    expect(feed).toContain("shouldShowProgressiveFeedPaginationFooter");
    expect(feed).toContain("setNoGrowthBlockedState(true)");
  });
});
