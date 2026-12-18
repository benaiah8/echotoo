/**
 * People PTR ownership + shared empty-state card contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PEOPLE_DECK_PREFETCH_REMAINING } from "./people/matchDeckNavigation";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("People PTR ownership + empty cards", () => {
  const carousel = read("pages/people/MatchDeckCarousel.tsx");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const plans = read("pages/people/OpenPlanDeckBody.tsx");
  const groups = read("pages/people/GroupUpDeckBody.tsx");
  const emptyCard = read("components/people/PeopleDeckEmptyCard.tsx");
  const copy = read("pages/people/peopleUiCopy.ts");
  const ptr = read("hooks/useHomePullToRefresh.ts");
  const media = read("lib/people/peopleCandidateMediaPresentation.ts");
  const nav = read("lib/people/matchDeckNavigation.ts");

  it("1–4: PTR can begin on populated Duo/Discover/Plans/Groups New surfaces", () => {
    // Vertical feed scroll root — PTR still owned by MatchDeckOverlay surface.
    expect(overlay).toContain("data-people-ptr-surface");
    expect(overlay).toContain("PeoplePullRefreshIndicator");
    expect(overlay).not.toContain("useHomePullToRefresh");
    expect(read("components/people/PeoplePullRefreshIndicator.tsx")).toContain(
      "useHomePullToRefresh"
    );
    expect(overlay).toContain('kind: "groups_new"');
    expect(overlay).toContain("hardRefreshPeopleDeckScope");
    expect(overlay).toContain("PeopleFeedList");
    expect(plans).toContain("PeopleFeedList");
    expect(groups).toContain("PeopleFeedList");
  });

  it("5–6: axis lock remains on shared PTR hook", () => {
    expect(ptr).toContain("dy > 10 && dy > Math.abs(dx) * 1.2");
    expect(ptr).toContain("Math.abs(dx) > 10 && Math.abs(dx) > dy");
    // Legacy Embla file still documents PTR non-block on pointerDown (unused by feed).
    expect(carousel).toContain("Do NOT acquire PTR block here");
  });

  it("5b: People PTR reads live feed-list scrollTop (Duo falls back to 0)", () => {
    expect(overlay).toContain('querySelectorAll("[data-people-feed-list]")');
    expect(overlay).toContain("node.clientHeight > 0");
    expect(overlay).toContain("return node.scrollTop");
    expect(overlay).toContain('querySelector("[data-people-deck-carousel-host]")');
    expect(overlay).not.toContain("getScrollTop: () => 0");
    expect(ptr).toContain("SCROLL_TOP_TOLERANCE");
    expect(ptr).toContain("readScrollTop() > SCROLL_TOP_TOLERANCE");
  });

  it("7–8: lightbox/fullscreen + Create cover still block PTR", () => {
    expect(overlay).toContain("acquirePullToRefreshBlock");
    expect(overlay).toContain("peopleTabsCovered");
    expect(read("components/ImageLightbox.tsx")).toContain(
      "acquirePullToRefreshBlock"
    );
    expect(read("components/PublishedMediaFullscreenViewer.tsx")).toContain(
      "acquirePullToRefreshBlock"
    );
  });

  it("9–12: empty Duo/Discover/Plans/Groups New use shared card", () => {
    expect(overlay).toContain("<PeopleDeckEmptyCard");
    expect(overlay).toContain('kind={visualScope === "discover" ? "discover" : "duo"}');
    expect(overlay).toContain('geographic: visualScope === "discover"');
    expect(plans).toContain('kind="plans"');
    expect(plans).toContain("<PeopleDeckEmptyCard");
    expect(groups).toContain('kind="groups_new"');
    expect(groups).toContain("<PeopleDeckEmptyCard");
  });

  it("13: Groups Yours empty remains text-only", () => {
    expect(groups).toContain("groupUpBrowseYoursEmpty");
    expect(groups).toMatch(
      /browseTab === "yours"[\s\S]*groupUpBrowseYoursEmpty/
    );
    expect(groups).not.toMatch(
      /browseTab === "yours"[\s\S]{0,200}PeopleDeckEmptyCard/
    );
  });

  it("14–15: shared geometry + gradient edge reused", () => {
    expect(emptyCard).toContain("computePeopleDiscoverCardMetrics");
    expect(emptyCard).toContain('chromeProfile: "mine"');
    expect(emptyCard).toContain("fullWidthSlide: true");
    expect(emptyCard).toContain("PEOPLE_MINE_CARD_RADIUS");
    expect(emptyCard).toContain("PEOPLE_MINE_DEPTH_SHADOW");
    expect(emptyCard).toContain("peopleMineCardTransform");
    expect(emptyCard).toContain("peopleMineUnseenEdgeRingStyle");
    expect(emptyCard).not.toContain("PEOPLE_MINE_UNSEEN_EDGE_GRADIENT");
    expect(emptyCard).toContain("PEOPLE_EDGE_CARD_SURFACE_CLASS");
    expect(emptyCard).toContain("#d5d8de");
    expect(emptyCard).not.toContain("#f2efe6");
    expect(emptyCard).toContain("data-people-deck-carousel-host");
    expect(media).toContain("export function peopleMineUnseenEdgeRingStyle");
  });

  it("16b: filtered empties use a compact panel and do not navigate home", () => {
    const panel = read("components/people/PeopleFilteredEmptyPanel.tsx");
    expect(overlay).toContain("<PeopleFilteredEmptyPanel");
    expect(overlay).toContain("filteredEventsEmpty");
    expect(overlay).toContain("filteredDuoEmpty");
    expect(plans).toContain("<PeopleFilteredEmptyPanel");
    expect(plans).toContain("filteredPlansEmpty");
    expect(groups).toContain("<PeopleFilteredEmptyPanel");
    expect(groups).toContain("filteredGroupsEmpty");
    expect(panel).toContain("data-people-filtered-empty");
    expect(panel).toContain("pointer-events-none");
    expect(panel).toContain("pointer-events-auto");
    expect(panel).toContain("filteredClearCta");
    expect(panel).toContain("bg-[var(--surface)]");
    expect(panel).not.toContain("flex-1");
    expect(panel).not.toContain("fixed");
    expect(panel).not.toContain("#f2efe6");
    expect(panel).not.toContain("navigate");
    expect(panel).not.toContain("Paths.home");
    expect(overlay).toContain('data-people-filtered-empty-host="true"');
    expect(groups).toContain('data-people-filtered-empty-host="true"');
    const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
    expect(today).toContain('data-people-today-empty="events"');
    expect(today).toContain('data-people-today-empty="plans"');
    expect(today).toContain("todayExploreOtherDates");
  });

  it("16: empty states use shared empty card (no edge-nav zero state)", () => {
    expect(overlay).toContain("<PeopleDeckEmptyCard");
    expect(plans).toContain("<PeopleDeckEmptyCard");
    expect(groups).toContain("<PeopleDeckEmptyCard");
    expect(plans).toContain("isTrueCaughtUpState");
    expect(groups).toContain("isTrueCaughtUpState");
  });

  it("17: empty card remains inside PTR surface + card-stack peeks", () => {
    const ptrIdx = overlay.indexOf('data-people-ptr-surface="true"');
    const emptyIdx = overlay.indexOf("<PeopleDeckEmptyCard");
    expect(ptrIdx).toBeGreaterThan(-1);
    expect(emptyIdx).toBeGreaterThan(ptrIdx);
    expect(emptyCard).toContain("pointer-events-none");
    expect(emptyCard).toContain("data-people-deck-empty");
    expect(emptyCard).toContain("data-people-deck-empty-backing");
    expect(emptyCard).toContain('STACK_BACKING_ROLES');
  });

  it("18–21: empty gating truthful", () => {
    expect(overlay).toContain("isTrueCaughtUpState");
    expect(overlay).toContain("!peoplePtrRefreshing");
    expect(overlay).toContain("!showLoading");
    expect(overlay).toContain("!showError");
    expect(overlay).toContain("trueCaughtUp");
    expect(overlay).toContain("PeopleDuoCardSkeleton");
    expect(overlay).toContain("isDiscoverScope");
    expect(plans).toContain("isTrueCaughtUpState");
    expect(plans).toContain("deckLoadError");
    expect(groups).toContain("isTrueCaughtUpState");
    expect(groups).toContain("deckLoadError");
    expect(nav).toContain("visibleCount === 0");
    expect(nav).toContain("!options.hasMore");
    expect(nav).toContain("!options.loadMoreInFlight");
  });

  it("22–25: copy + CTAs", () => {
    expect(copy).toContain('deckEmpty: "No Duos yet"');
    expect(copy).toContain(
      "Find an event you'd like to attend and tap Duo to meet others going too."
    );
    expect(copy).toContain("Explore events");
    expect(overlay).toContain("handleEmptyExploreHome");
    expect(overlay).toContain("appHomePath()");
    expect(copy).toContain('discoverEmpty: "Nothing to discover yet"');
    expect(overlay).toMatch(
      /visualScope === "discover"[\s\S]*ctaLabel: visualScope === "discover"[\s\S]*undefined/
    );
    expect(copy).toContain('openPlansEmpty: "No open plans yet"');
    expect(copy).toContain(
      "Open Plans will appear here as people start making plans. You can start one from a place post."
    );
    expect(copy).toContain("Create a plan");
    expect(plans).toContain("enterCreateAsDefaultPost");
    expect(copy).toContain('groupUpBrowseNewEmpty: "No groups to join yet"');
    expect(copy).toContain(
      "Start a Group Up from a post, or explore what others are planning."
    );
    expect(copy).toContain('groupUpBrowseYoursEmptyTitle: "No groups yet"');
    expect(copy).toContain(
      "Groups you've joined or requested to join will appear here."
    );
    expect(copy).toContain("Explore posts");
    expect(groups).toContain("appHomePath()");
    expect(groups).toContain("groupUpBrowseYoursEmptyTitle");
    expect(emptyCard).toContain('duo: "🤝"');
    expect(emptyCard).toContain('discover: "✨"');
    expect(emptyCard).toContain('plans: "🗓️"');
    expect(emptyCard).toContain('groups_new: "👥"');
  });

  it("26–28: no DB/RPC churn; seen-sync + page size/prefetch unchanged", () => {
    expect(PEOPLE_DECK_PREFETCH_REMAINING).toBe(8);
    expect(read("hooks/usePairUpCandidates.ts")).toContain(
      "options?.limit ?? 20"
    );
    expect(read("hooks/useOpenPlanCandidates.ts")).toContain(
      "options?.limit ?? 20"
    );
    expect(read("hooks/useGroupUpCandidates.ts")).toContain(
      "options?.limit ?? 20"
    );
    expect(read("lib/people/peopleDeckSeenSync.ts")).toContain(
      "people_deck_seen"
    );
    expect(emptyCard).not.toContain("supabase");
    expect(emptyCard).not.toContain("rpc(");
  });
});
