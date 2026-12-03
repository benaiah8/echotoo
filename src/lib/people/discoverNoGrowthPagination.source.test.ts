/**
 * B1: Discover no-growth blockedLength recovery + skeleton soft-block.
 * Preserves A1/A2 contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Discover no-growth pagination wiring (B1)", () => {
  const list = read("components/people/PeopleFeedList.tsx");
  const nav = read("lib/people/matchDeckNavigation.ts");
  const a1 = read("lib/people/peopleDiscoverSegmentPtr.source.test.ts");
  const a2 = read("lib/people/peoplePairUpFilterGeneration.source.test.ts");

  it("keeps 400ms lock and blockedLength guard", () => {
    expect(list).toContain("blockedLengthRef.current = orderedLenRef.current");
    expect(list).toContain(
      "if (blockedLengthRef.current === orderedLenRef.current) return"
    );
    expect(list).toContain("}, 400)");
  });

  it("schedules bounded Discover settle retry after real in-flight", () => {
    expect(nav).toContain("PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX = 2");
    expect(list).toContain("shouldClearDiscoverBlockedLengthOnSettle");
    expect(list).toContain("scheduleDiscoverNoGrowthSettleRetry");
    expect(list).toContain("discoverSawFlightRef");
    expect(list).toContain("if (!discoverSawFlightRef.current)");
    expect(list).toContain("PEOPLE_DISCOVER_NO_GROWTH_RETRY_MAX");
  });

  it("clears block on scroll, growth, hidden→visible, filter/scrollReset, exhaustion", () => {
    expect(list).toContain("userScrolled: true");
    expect(list).toContain("lengthGrew: true");
    expect(list).toContain("if (hiddenFeedRef.current)");
    expect(list).toContain("setDiscoverNoGrowthBlockedUi(false)");
    const reset = list.slice(
      list.indexOf("if (scrollResetSeenRef.current === scrollResetKey)"),
      list.indexOf("if (scrollResetSeenRef.current === scrollResetKey)") + 500
    );
    expect(reset).toContain("discoverNoGrowthRetriesRef.current = 0");
    expect(reset).toContain("blockedLengthRef.current = null");
  });

  it("skeleton uses noGrowthBlocked; does not add a global spinner RPC", () => {
    expect(list).toContain("noGrowthBlocked: discoverNoGrowthBlockedUi");
    expect(nav).toContain("noGrowthBlocked");
    expect(list).not.toContain("hardRefresh(");
  });

  it("does not change page size or prefetch viewports", () => {
    expect(nav).toContain("PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS = 2");
    expect(list).toContain("PEOPLE_DISCOVER_SCROLL_PREFETCH_VIEWPORTS");
  });

  it("A1 Combined/Today PTR settle remains", () => {
    expect(a1).toContain("commitCombinedDiscoverPtr");
    expect(a1).toContain("return commitTodayDiscoverPtr()");
  });

  it("A2 filter-generation validating remains", () => {
    expect(a2).toContain("pairUpFlagsAfterFilterIdentityChange");
    expect(a2).toContain("pairUpFlagsAfterOwnedFetchSettle");
  });
});
