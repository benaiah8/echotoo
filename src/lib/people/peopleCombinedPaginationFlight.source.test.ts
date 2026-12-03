/**
 * P7d: Combined owns Events/Plans loadMore in-flight for P7a skeleton latch.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("P7d Combined pagination in-flight ownership (source)", () => {
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
  const list = read("components/people/PeopleFeedList.tsx");

  it("1. Combined owns eventsFlight/plansFlight React state for the latch", () => {
    expect(combined).toContain("const [eventsFlight, setEventsFlight]");
    expect(combined).toContain("const [plansFlight, setPlansFlight]");
    expect(combined).toContain("const [rpcFlight, setRpcFlight]");
    expect(combined).toContain("beginEventsFlight");
    expect(combined).toContain("endEventsFlight");
    expect(combined).toContain("beginPlansFlight");
    expect(combined).toContain("endPlansFlight");
    expect(combined).toContain("beginRpcFlight");
    expect(combined).toContain("endRpcFlight");
    expect(combined).toContain("inFlight: eventsFlight");
    expect(combined).toContain("inFlight: plansFlight");
    expect(combined).toContain("inFlight: rpcFlight");
  });

  it("2. flight starts before onLoadMore and clears in finally", () => {
    const eventsAt = combined.indexOf("beginEventsFlight()");
    const eventsLoad = combined.indexOf("events.onLoadMore()", eventsAt);
    const eventsEnd = combined.indexOf("endEventsFlight()", eventsLoad);
    expect(eventsAt).toBeGreaterThan(-1);
    expect(eventsLoad).toBeGreaterThan(eventsAt);
    expect(eventsEnd).toBeGreaterThan(eventsLoad);

    const plansAt = combined.indexOf("beginPlansFlight()");
    const plansLoad = combined.indexOf("plans.onLoadMore()", plansAt);
    const plansEnd = combined.indexOf("endPlansFlight()", plansLoad);
    expect(plansAt).toBeGreaterThan(-1);
    expect(plansLoad).toBeGreaterThan(plansAt);
    expect(plansEnd).toBeGreaterThan(plansLoad);
  });

  it("3. latch does not use overlay loadMoreInFlight props (no competing owner)", () => {
    expect(combined).not.toContain("inFlight: events.loadMoreInFlight");
    expect(combined).not.toContain("inFlight: plans?.loadMoreInFlight");
    expect(combined).toContain("Feed P7a latch from Combined-owned flight only");
  });

  it("4. Phase 3B feed-footer chrome + two-row skeleton; sentinels stay in-section", () => {
    expect(combined).toContain("data-people-combined-pagination-footer");
    expect(combined).toContain('data-people-combined-section-end="events"');
    expect(combined).toContain('data-people-combined-section-end="plans"');
    expect(combined).toContain('data-people-combined-pagination-skeleton="events"');
    expect(combined).toContain('data-people-combined-pagination-skeleton="plans"');
    expect(combined).toContain("eventsExpecting.showPaginationSkeleton");
    expect(combined).toContain("plansExpecting.showPaginationSkeleton");
    const skel = read("components/people/PeopleDiscoverFeedSkeleton.tsx");
    expect(skel).toContain("return 2;");
  });

  it("5. hide/reset clears flight so no-op/cancel cannot stick", () => {
    expect(combined).toContain("endEventsFlight();\n      endPlansFlight();");
    expect(combined).toMatch(
      /if \(visible\) return;[\s\S]*?endEventsFlight\(\);[\s\S]*?endPlansFlight\(\);[\s\S]*?endRpcFlight\(\);/
    );
  });

  it("5b. RPC mode pages through one flight owner and returns early", () => {
    const rpcGate = combined.indexOf("if (rpcMode && rpc)");
    const beginRpc = combined.indexOf("beginRpcFlight()", rpcGate);
    const loadRpc = combined.indexOf("rpc.onLoadMore()", beginRpc);
    const endRpc = combined.indexOf("endRpcFlight()", loadRpc);
    const earlyReturn = combined.indexOf("return;", endRpc);
    const wantEvents = combined.indexOf("const wantEvents = Boolean(", earlyReturn);
    expect(rpcGate).toBeGreaterThan(-1);
    expect(beginRpc).toBeGreaterThan(rpcGate);
    expect(loadRpc).toBeGreaterThan(beginRpc);
    expect(endRpc).toBeGreaterThan(loadRpc);
    expect(earlyReturn).toBeGreaterThan(endRpc);
    expect(wantEvents).toBeGreaterThan(earlyReturn);
  });

  it("6. Today and Events filtered paths unchanged (no Combined flight helpers)", () => {
    expect(today).not.toContain("beginEventsFlight");
    expect(today).toContain("deck.events.loadingMore");
    // Events list flight is owned by MatchDeckOverlay, not Combined helpers.
    expect(overlay).toContain("setLoadMoreInFlight(true)");
    expect(list).toContain("loadMoreInFlight");
    expect(overlay).toContain("PeopleDiscoverCombinedBody");
  });

  it("7. Combined still calls existing onLoadMore — no extra fetch API", () => {
    expect(combined).toContain("events.onLoadMore()");
    expect(combined).toContain("plans.onLoadMore()");
    expect(combined).not.toContain("discover?.loadMore");
    expect(combined).not.toContain("list_discover_pair_up_candidates");
  });
});
