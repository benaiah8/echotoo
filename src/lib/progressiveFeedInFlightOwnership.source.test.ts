/**
 * Phase 2B wiring in ProgressiveFeed + preserve P0/R1A/R1A.1/H2 contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("progressiveFeedInFlightOwnership source (Phase 2B)", () => {
  const feed = read("src/components/ProgressiveFeed.tsx");
  const helper = read("src/lib/progressiveFeedInFlightOwnership.ts");
  const home = read("src/pages/HomePage.tsx");
  const ownProfile = read("src/sections/profile/OwnProfilePostsSection.tsx");
  const otherProfile = read(
    "src/sections/profile/OtherProfilePostsSection.tsx"
  );

  it("1. ProgressiveFeed uses generation-owned in-flight map", () => {
    expect(feed).toContain('from "../lib/progressiveFeedInFlightOwnership"');
    expect(feed).toContain("createInFlightOffsetOwners");
    expect(feed).toContain("claimInFlightOffset");
    expect(feed).toContain("releaseInFlightOffsetIfOwner");
    expect(feed).toContain("planLoadMoreTimeoutCleanup");
    expect(feed).toContain("inFlightOffsetsRef = useRef(createInFlightOffsetOwners())");
  });

  it("2. timeout plans cleanup before early-return; superseded can release pin", () => {
    const timeoutAt = feed.indexOf("planLoadMoreTimeoutCleanup({");
    expect(timeoutAt).toBeGreaterThan(-1);
    const block = feed.slice(timeoutAt, timeoutAt + 4500);
    expect(block).toContain("releaseInFlightOffsetIfOwner");
    expect(block).toContain("kind: plan.kind");
    expect(block).toContain("cancelRpc: plan.cancelRpc");
    expect(block).toContain("if (plan.cancelRpc)");
    expect(block).toContain('superseded_pin_only');
    expect(block).toContain("rearmNearEndObserver()");
  });

  it("3. finally only releases pin when this generation owns it", () => {
    const finallyAt = feed.indexOf("// Phase 2B: only drop the pin if this generation still owns it.");
    expect(finallyAt).toBeGreaterThan(-1);
    const block = feed.slice(finallyAt, finallyAt + 350);
    expect(block).toContain("releaseInFlightOffsetIfOwner");
    expect(block).not.toContain("inFlightOffsetsRef.current.delete(dedupeKey)");
  });

  it("4. hide clears keys via Map.keys() and cancels those RPCs", () => {
    expect(feed).toContain("Array.from(inFlightOffsetsRef.current.keys())");
    expect(feed).toContain("inFlightOffsetsRef.current.clear()");
  });

  it("5. R1A abandon still does not cancel offset-0", () => {
    const abandonFnAt = feed.indexOf(
      "const abandonSoftRefreshForPagination = useCallback"
    );
    const abandonFn = feed.slice(abandonFnAt, abandonFnAt + 700);
    expect(abandonFn).not.toContain("cancelInFlightLoadItems");
  });

  it("6. R1A.1 helpers and P0 sentinel remain", () => {
    expect(feed).toContain("canProgressiveFeedObserverLoadMore");
    expect(feed).toContain("canProgressiveFeedRearmNearEnd");
    expect(feed).toContain("bindSentinelNode");
    expect(feed).toContain("sentinelEpoch");
    expect(feed).toContain("shouldShowProgressiveFeedPaginationFooter");
  });

  it("7. Home Default All / filtered and Profile soft contracts remain", () => {
    expect(home).toContain("skipOffsetZeroHeadReplace={browseIsTrueDefaultAll}");
    expect(home).toContain(
      "backgroundRevalidateOnMount={!browseIsTrueDefaultAll}"
    );
    expect(ownProfile).toContain("backgroundRevalidateOnMount");
    expect(otherProfile).toContain("backgroundRevalidateOnMount");
  });

  it("8. helper forbids superseded cancel", () => {
    expect(helper).toContain("cancelRpc: false");
    expect(helper).toContain("superseded_pin_only");
    expect(helper).toContain("never on superseded timeouts");
  });
});
