/**
 * P7b two-row skeletons + Phase 3B feed-footer placement (cards above chrome).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("People pagination skeleton consistency (source)", () => {
  const discoverSkel = read("components/people/PeopleDiscoverFeedSkeleton.tsx");
  const plansSkel = read("components/people/PeoplePlansGroupsFeedSkeleton.tsx");
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
  const list = read("components/people/PeopleFeedList.tsx");
  const helpers = read("lib/people/peopleSectionPaginationExpecting.ts");
  const nav = read("lib/people/matchDeckNavigation.ts");

  it("1. Discover and Plans pagination variants render two rows", () => {
    expect(discoverSkel).toContain("function rowCount");
    expect(discoverSkel).toContain("return 2;");
    expect(plansSkel).toContain("function rowCount");
    expect(plansSkel).toContain("return 2;");
    expect(discoverSkel).not.toContain('pagination" ? 1');
    expect(plansSkel).not.toContain('pagination" ? 1');
  });

  it("2. Phase 3B Combined: dual-deck section sentinels before dual footer", () => {
    const eventsEndAt = combined.indexOf(
      'data-people-combined-section-end="events"'
    );
    const plansEndAt = combined.indexOf(
      'data-people-combined-section-end="plans"'
    );
    const dualFooterAt = combined.indexOf(
      "eventsExpecting.showPaginationSkeleton ||",
      plansEndAt
    );
    const eventsSkelAt = combined.indexOf(
      'data-people-combined-pagination-skeleton="events"',
      dualFooterAt
    );
    const plansSkelAt = combined.indexOf(
      'data-people-combined-pagination-skeleton="plans"',
      eventsSkelAt
    );
    expect(eventsEndAt).toBeGreaterThan(-1);
    expect(plansEndAt).toBeGreaterThan(eventsEndAt);
    expect(dualFooterAt).toBeGreaterThan(plansEndAt);
    expect(eventsSkelAt).toBeGreaterThan(dualFooterAt);
    expect(plansSkelAt).toBeGreaterThan(eventsSkelAt);
  });

  it("3. Phase 3B Combined: dual skeleton chrome is after both dual section ends", () => {
    const plansEndAt = combined.indexOf(
      'data-people-combined-section-end="plans"'
    );
    const eventsSkelAt = combined.indexOf(
      'data-people-combined-pagination-skeleton="events"',
      plansEndAt
    );
    const plansSkelAt = combined.indexOf(
      'data-people-combined-pagination-skeleton="plans"',
      eventsSkelAt
    );
    expect(eventsSkelAt).toBeGreaterThan(plansEndAt);
    expect(plansSkelAt).toBeGreaterThan(plansEndAt);
  });

  it("3b. Architecture B Combined RPC: sentinel then two-row footer", () => {
    const rpcEndAt = combined.indexOf('data-people-combined-section-end="rpc"');
    const rpcFooterGate = combined.indexOf(
      "rpcExpecting.showPaginationSkeleton",
      0
    );
    const eventsSkelAt = combined.indexOf(
      'data-people-combined-pagination-skeleton="events"'
    );
    const plansSkelAt = combined.indexOf(
      'data-people-combined-pagination-skeleton="plans"',
      eventsSkelAt
    );
    expect(rpcEndAt).toBeGreaterThan(-1);
    expect(rpcFooterGate).toBeGreaterThan(-1);
    expect(eventsSkelAt).toBeGreaterThan(rpcEndAt);
    expect(plansSkelAt).toBeGreaterThan(eventsSkelAt);
    expect(eventsSkelAt).toBeLessThan(
      combined.indexOf('data-people-combined-section-end="events"')
    );
    expect(combined).toContain('data-people-combined-pagination-rows="2"');
    expect(combined).toContain('variant="pagination" rows={1}');
  });

  it("4. Combined footer still owns independent Events/Plans skeleton attrs", () => {
    expect(combined).toContain(
      'data-people-combined-pagination-skeleton="events"'
    );
    expect(combined).toContain(
      'data-people-combined-pagination-skeleton="plans"'
    );
    expect(combined).toContain("data-people-combined-pagination-footer");
  });

  it("5. Combined still gates chrome on expecting latch / hasMore helper", () => {
    expect(combined).toContain("eventsExpecting.showPaginationSkeleton");
    expect(combined).toContain("plansExpecting.showPaginationSkeleton");
    expect(helpers).toContain("shouldShowPeopleSectionPaginationSkeleton");
  });

  it("6. Today feed footer + Events list wiring; no list key churn", () => {
    expect(today).toContain('data-people-today-pagination-footer="true"');
    expect(today).toContain('variant="pagination"');
    expect(today).toContain("eventsExpecting.showPaginationSkeleton");
    expect(list).toContain('<PeopleDiscoverFeedSkeleton variant="pagination" />');
    expect(list).toContain("shouldShowDiscoverPaginationSkeleton");
    expect(list).toContain('loadMorePlaceholder?: "text" | "discover" | "plans" | "groups"');
    expect(read("pages/people/OpenPlanDeckBody.tsx")).toContain(
      'loadMorePlaceholder="plans"'
    );
    expect(read("pages/people/GroupUpDeckBody.tsx")).toContain(
      'loadMorePlaceholder="groups"'
    );
    expect(combined).not.toContain("key={`pagination");
    expect(today).not.toContain("key={`pagination");
  });

  it("7. Initial vs pagination variants remain distinct; no redundant headings", () => {
    expect(combined).toContain('variant="initial"');
    expect(combined).toContain('variant="pagination"');
    expect(combined).toContain("embeddedInFeedColumn");
    expect(combined).not.toContain("<h2");
    expect(combined).not.toContain("<h3");
    expect(combined).toContain("aria-label={peopleUiCopy.todayEventsHeading}");
    expect(combined).toContain("aria-label={peopleUiCopy.todayPlansHeading}");
  });

  it("7b. Phase 3D embedded initial skips feed column shell (no double gutter)", () => {
    expect(discoverSkel).toContain("embeddedInFeedColumn");
    expect(plansSkel).toContain("embeddedInFeedColumn");
    expect(today).toContain("embeddedInFeedColumn");
  });

  it("8. P7a latch, P7d flight, and fetch ownership remain", () => {
    expect(list).toContain("presentationPending");
    expect(list).toContain("setDiscoverExpectingPage");
    expect(today).toContain("notePaginationExpected");
    expect(combined).toContain("notePaginationExpected");
    expect(combined).toContain("inFlight: eventsFlight");
    expect(combined).toContain("inFlight: plansFlight");
    expect(combined).toContain("events.onLoadMore()");
    expect(combined).toContain("plans.onLoadMore()");
    // Phase 4C: Combined RPC reuses Discover staging hook behind its own DEV gate.
    expect(combined).toContain("useDiscoverStagedPresentation");
    expect(combined).toContain("stagedFlagEnabled");
    expect(combined).not.toContain("ProgressiveFeed");
  });

  it("9. Phase 3B Home H2: bare nearEnd must not drive skeleton visibility", () => {
    expect(nav).toContain("near-end alone is not pending");
    expect(nav).toContain(
      "return options.loadMoreInFlight || options.expectingPage === true"
    );
    // nearEnd must not be the sole return path anymore.
    expect(nav).not.toMatch(/return options\.nearEnd/);
  });

  it("10. Phase 3B Today: section ends precede feed pagination footer", () => {
    const eventsEndAt = today.indexOf('data-people-today-section-end="events"');
    const plansEndAt = today.indexOf('data-people-today-section-end="plans"');
    const footerAt = today.indexOf('data-people-today-pagination-footer="true"');
    expect(eventsEndAt).toBeGreaterThan(-1);
    expect(plansEndAt).toBeGreaterThan(-1);
    expect(footerAt).toBeGreaterThan(Math.max(eventsEndAt, plansEndAt));
  });
});
