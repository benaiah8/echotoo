/**
 * P0 wiring: ProgressiveFeed timeout / hide / soft-refresh cancel hung RPCs.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("progressiveFeedHungRequestRecovery wiring (P0)", () => {
  const feed = read("src/components/ProgressiveFeed.tsx");
  const home = read("src/pages/HomePage.tsx");
  const section = read("src/sections/home/HomePostsSection.tsx");
  const api = read("src/api/queries/getPublicFeed.ts");

  it("1. loadMore timeout cancels in-flight RPC before rearm when current", () => {
    const timeoutAt = feed.indexOf("planLoadMoreTimeoutCleanup({");
    expect(timeoutAt).toBeGreaterThan(-1);
    // Include DEV stall notes (attemptId / lease phase) that sit inside the timeout path.
    const timeoutBlock = feed.slice(timeoutAt, timeoutAt + 4200);
    expect(timeoutBlock).toContain("if (plan.cancelRpc)");
    expect(timeoutBlock).toContain("cancelInFlightLoadItems?.(");
    expect(timeoutBlock).toContain("rearmNearEndObserver()");
    expect(timeoutBlock).toContain("releaseInFlightOffsetIfOwner");
    expect(timeoutBlock).toContain("expireFeedLoadingLease({");
  });

  it("2. soft refresh has a bounded timeout that clears softRefreshInFlight", () => {
    expect(feed).toContain("softRefresh: TIMEOUT");
    expect(feed).toContain("softRefreshInFlightRef.current = false");
    expect(feed).toContain("cancelInFlightLoadItems?.(0, runLimit)");
  });

  it("3. hide clears inFlightOffsets and cancels those RPCs", () => {
    expect(feed).toContain("inFlightOffsetsRef.current.clear()");
    expect(feed).toContain("cancelInFlightLoadItems?.(offset, limit)");
    // H2 budget preserved
    expect(feed).toContain(
      "do NOT clear noGrowthBlocked or emptyDisplayStreak on hide"
    );
  });

  it("4. Home wires cancelPublicFeedOptimizedInFlight for browse + search", () => {
    expect(home).toContain("cancelPublicFeedOptimizedInFlight");
    expect(home).toContain("cancelBrowsePostsInFlight");
    expect(home).toContain("cancelSearchPostsInFlight");
    expect(home).toContain(
      "cancelInFlightLoadItems={cancelBrowsePostsInFlight}"
    );
    expect(home).toContain(
      "cancelInFlightLoadItems={cancelSearchPostsInFlight}"
    );
    expect(section).toContain("cancelInFlightLoadItems={cancelInFlightLoadItems}");
  });

  it("5. API exposes scoped cancel + identity-safe finally", () => {
    expect(api).toContain("export function buildPublicFeedOptimizedDedupeKey");
    expect(api).toContain("export function cancelPublicFeedOptimizedInFlight");
    expect(api).toContain("feedRpcInFlight.get(dedupeKey) === promise");
    expect(api).toContain("requestManager.cancel(key)");
  });

  it("6. does not introduce automatic retry storms on timeout", () => {
    const timeoutAt = feed.indexOf("planLoadMoreTimeoutCleanup({");
    const timeoutBlock = feed.slice(timeoutAt, timeoutAt + 4200);
    expect(timeoutBlock).not.toContain("loadMoreRef.current?.()");
    expect(timeoutBlock).toContain("rearmNearEndObserver()");
  });
});
