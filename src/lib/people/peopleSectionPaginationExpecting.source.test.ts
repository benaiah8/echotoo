/**
 * P7a Combined/Today wiring — presentation latch without fetch ownership.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("P7a Combined/Today pagination expecting (source)", () => {
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
  const hook = read("hooks/usePeopleSectionPaginationExpecting.ts");

  it("1. Combined/Today use shared expecting hook and skeleton helper", () => {
    expect(combined).toContain("usePeopleSectionPaginationExpecting");
    expect(today).toContain("usePeopleSectionPaginationExpecting");
    expect(combined).toContain("notePaginationExpected");
    expect(today).toContain("notePaginationExpected");
    expect(combined).toContain("showPaginationSkeleton");
    expect(today).toContain("showPaginationSkeleton");
  });

  it("2. latch is armed before loadMore; does not replace onLoadMore", () => {
    expect(combined).toContain("eventsExpecting.notePaginationExpected()");
    expect(combined).toContain("events.onLoadMore()");
    expect(today).toContain("eventsExpecting.notePaginationExpected()");
    expect(today).toContain("deck.loadMoreEvents()");
    expect(hook).toContain("never fetches or owns cursors");
  });

  it("3. filter/reset keys clear latch identity", () => {
    expect(combined).toContain("eventsPaginationResetKey");
    expect(today).toContain("deck.day");
    expect(today).toContain("sections");
    expect(hook).toContain("opts.resetKey");
  });

  it("4. existing P6 Events list contracts remain (PeopleFeedList expectingPage)", () => {
    const list = read("components/people/PeopleFeedList.tsx");
    expect(list).toContain("setDiscoverExpectingPage");
    expect(list).toContain("shouldShowDiscoverPaginationSkeleton");
    expect(list).toContain("presentationPending");
  });

  it("5. does not touch Home ProgressiveFeed / Plans virtualization", () => {
    expect(combined).not.toContain("ProgressiveFeed");
    // Phase 4C: Combined RPC reuses Discover staging behind Combined DEV gate.
    expect(combined).toContain("useDiscoverStagedPresentation");
    expect(today).not.toContain("useDiscoverStagedPresentation");
    expect(hook).not.toContain("loadItems");
  });
});
