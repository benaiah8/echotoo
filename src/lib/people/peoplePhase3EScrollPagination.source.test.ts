/**
 * Phase 3E acceptance — Combined/Today scroll guards + dual-section pagination.
 *
 * Acceptance (behavioral):
 * A1. Pagination / row growth must not re-apply scroll restore while the feed
 *     is already visible and not pending restore (no backward snap).
 * A2. Warm tab return / key change / hide→show still restore via pending+hidden.
 * A3. Filter/hard reset still clears memory and scrolls to 0.
 * A4. When Events and Plans both qualify, both load in the same maybePaginate turn.
 * A5. Hidden / not-opened feeds do not paginate; Combined flight ownership stays
 *     sync (begin before load, end in finally); Today uses deck.loadingMore.
 * A6. Overlay skips redundant index remaining≤8 prefetch for Discover Events
 *     (PeopleFeedList owns scroll prefetch); Combined already skipped.
 * A7. Independent scroll keys, skeletons, staged presentation, and ranking paths
 *     remain untouched by this phase.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("Phase 3E Combined/Today scroll + pagination (source)", () => {
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const memory = read("lib/people/peopleFeedScrollMemory.ts");
  const list = read("components/people/PeopleFeedList.tsx");

  it("A1. restore is gated; layout effect is not length-driven", () => {
    expect(memory).toContain("export function tryPeopleFeedScrollRestore");
    expect(combined).toContain("tryPeopleFeedScrollRestore");
    expect(today).toContain("tryPeopleFeedScrollRestore");
    expect(combined).toContain("pendingScrollRestoreRef");
    expect(today).toContain("pendingScrollRestoreRef");
    expect(combined).toContain("applyingScrollRestoreRef");
    expect(today).toContain("applyingScrollRestoreRef");
    // No unconditional restorePeopleFeedScroll on row growth.
    expect(combined).not.toMatch(
      /restorePeopleFeedScroll\([\s\S]*?\},\s*\[deck\.events\.rows\.length/
    );
    expect(today).not.toMatch(
      /restorePeopleFeedScroll\([\s\S]*?\},\s*\[deck\.events\.rows\.length/
    );
    expect(combined).toContain(
      "}, [scrollMemoryKey, scrollResetKey, visible]);"
    );
    expect(today).toContain("}, [scrollMemoryKey, scrollResetKey]);");
    expect(combined).toContain("new ResizeObserver");
    expect(today).toContain("new ResizeObserver");
  });

  it("A2/A3. hide and reset preserve warm restore vs hard clear", () => {
    expect(combined).toMatch(
      /if \(visible\) return;[\s\S]*?hiddenFeedRef\.current = true;[\s\S]*?pendingScrollRestoreRef\.current = true;/
    );
    expect(today).toMatch(
      /if \(opened && visible\) return;[\s\S]*?hiddenFeedRef\.current = true;[\s\S]*?pendingScrollRestoreRef\.current = true;/
    );
    expect(combined).toContain("clearPeopleFeedScroll(scrollKeyRef.current)");
    expect(today).toContain("clearPeopleFeedScroll(scrollKeyRef.current)");
    expect(combined).toContain("root.scrollTop = 0");
    expect(today).toContain("root.scrollTop = 0");
    expect(combined).toMatch(
      /scrollResetSeenRef\.current !== scrollResetKey[\s\S]*?pendingScrollRestoreRef\.current = false/
    );
    expect(today).toMatch(
      /scrollResetSeenRef\.current !== scrollResetKey[\s\S]*?pendingScrollRestoreRef\.current = false/
    );
  });

  it("A4. dual-section qualify → parallel load; no Events early-return starve", () => {
    expect(combined).toContain("const wantEvents = Boolean(");
    expect(combined).toContain("const wantPlans = Boolean(");
    expect(combined).toContain("if (rpcMode && rpc)");
    expect(combined).toContain("rpc.onLoadMore()");
    expect(today).toContain("const wantEvents = Boolean(");
    expect(today).toContain("const wantPlans = Boolean(");
    expect(combined).toContain("if (!wantEvents && !wantPlans) return;");
    expect(today).toContain("if (!wantEvents && !wantPlans) return;");
    // Both sections evaluated before either flight starts.
    expect(combined.indexOf("const wantPlans = Boolean(")).toBeLessThan(
      combined.indexOf("if (wantEvents && eventsEnd)")
    );
    expect(combined.indexOf("if (wantEvents && eventsEnd)")).toBeLessThan(
      combined.indexOf("if (wantPlans && plans && plansEnd)")
    );
    expect(today.indexOf("const wantPlans = Boolean(")).toBeLessThan(
      today.indexOf("if (wantEvents)")
    );
    expect(today.indexOf("if (wantEvents)")).toBeLessThan(
      today.indexOf("if (wantPlans)")
    );
    // Pre-3E starve pattern: sync return after starting Events only.
    expect(combined).not.toMatch(
      /events\.onLoadMore\(\)[\s\S]{0,40}\);\s*return;/
    );
    expect(today).not.toMatch(/deck\.loadMoreEvents\(\);\s*return;/);
  });

  it("A5. ownership + hidden-tab gates stay synchronous", () => {
    expect(combined).toContain("if (!root || !visible) return;");
    expect(today).toContain("if (!root || !opened || !visible) return;");
    expect(combined).toContain("beginEventsFlight()");
    expect(combined).toContain("endEventsFlight()");
    expect(combined).toContain("inFlight: eventsFlightRef.current");
    expect(today).toContain("inFlight: deck.events.loadingMore");
    expect(today).toContain("inFlight: deck.plans.loadingMore");
    expect(overlay).toContain("if (!isPeopleTabVisible) return");
  });

  it("A6. overlay skips Combined + Events index prefetch redundancy", () => {
    expect(overlay).toContain('if (discoverFeed === "combined") return;');
    expect(overlay).toContain('if (discoverFeed === "events") return;');
    expect(list).toContain("shouldPrefetchDiscoverByScrollDistance");
    expect(list).toContain("pendingScrollRestoreRef");
  });

  it("A7. independent keys / staging / ranking surfaces not rewritten here", () => {
    expect(memory).toContain("PEOPLE_DISCOVER_COMBINED_SCROLL_KEY");
    expect(memory).toContain("PEOPLE_DISCOVER_TODAY_SCROLL_KEY");
    expect(combined).toContain("useDiscoverStagedPresentation");
    expect(combined).toContain("shouldGateCombinedRpcPaginationForStaging");
    expect(today).not.toContain("advanceDiscoverSessionWindow");
    expect(combined).not.toContain("setTimeout(");
    expect(today).not.toContain("setTimeout(");
  });
});
