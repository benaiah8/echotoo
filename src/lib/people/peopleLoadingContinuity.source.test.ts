/**
 * P6: Discover loading/skeleton continuity — source contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("People loading continuity (P6 source)", () => {
  it("1. Events list keeps real hasMore for chrome; suspends loadMore while staging", () => {
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(overlay).toContain("paginationSuspended={discoverStagingActive}");
    expect(overlay).toContain("presentationPending=");
    expect(overlay).toContain("hasMore={useDevMocks ? false : hasMore}");
    expect(overlay).not.toMatch(
      /hasMore=\{\s*useDevMocks \|\| discoverStagingActive \? false : hasMore\s*\}/
    );
    expect(overlay).toContain("discoverStagingActive");
    expect(overlay).toContain("<PeopleDiscoverFeedSkeleton variant=\"initial\" />");
  });

  it("2. PeopleFeedList gates tryLoadMore on paginationSuspended; skeleton honors presentationPending", () => {
    const list = read("components/people/PeopleFeedList.tsx");
    expect(list).toContain("paginationSuspended");
    expect(list).toContain("presentationPending");
    expect(list).toContain("if (paginationSuspendedRef.current) return;");
    expect(list).toContain("presentationPending");
    expect(list).toContain("showPaginationChrome");
    expect(list).toContain('variant="pagination"');
  });

  it("3. Today and Combined show pagination skeletons via expecting latch (P7a)", () => {
    const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    expect(today).toContain("data-people-today-pagination-skeleton=\"events\"");
    expect(today).toContain("data-people-today-pagination-skeleton=\"plans\"");
    expect(today).toContain("eventsExpecting.showPaginationSkeleton");
    expect(today).toContain("plansExpecting.showPaginationSkeleton");
    expect(combined).toContain("data-people-combined-pagination-skeleton=\"events\"");
    expect(combined).toContain("data-people-combined-pagination-skeleton=\"plans\"");
    expect(combined).toContain("eventsExpecting.showPaginationSkeleton");
    expect(combined).toContain("plansExpecting.showPaginationSkeleton");
  });

  it("4. helper documents presentationPending without implying network hasMore", () => {
    const nav = read("lib/people/matchDeckNavigation.ts");
    expect(nav).toContain("presentationPending");
    expect(nav).toContain("if (options.presentationPending === true) return true;");
  });
});
