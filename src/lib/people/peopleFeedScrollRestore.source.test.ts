/**
 * People scroll, pagination recheck, and photo-track overflow.
 * Source contracts for the Events/Plans restoration fixes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("People feed scroll restoration", () => {
  const list = read("components/people/PeopleFeedList.tsx");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const plans = read("pages/people/OpenPlanDeckBody.tsx");
  const groups = read("pages/people/GroupUpDeckBody.tsx");
  const photos = read("components/people/DiscoverFeedPhotoTrack.tsx");
  const page = read("pages/people/PeoplePage.tsx");
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const today = read("pages/people/PeopleDiscoverTodayBody.tsx");

  it("rechecks near-end when the list size changes and skips a hidden list", () => {
    expect(list).toContain("new ResizeObserver");
    expect(list).toContain("if (root.clientHeight <= 0)");
    expect(list).toContain("if (!hasMore || loadMoreInFlight || loadMoreLockRef.current) return");
    expect(list).toContain("if (nearEnd && hasMore && !loadMoreInFlight)");
  });

  it("keeps independent Events and Plans offsets and clears them on hard refresh", () => {
    expect(overlay).toContain("scrollMemoryKey={PEOPLE_DISCOVER_EVENTS_SCROLL_KEY}");
    expect(plans).toContain("scrollMemoryKey={PEOPLE_OPEN_PLANS_SCROLL_KEY}");
    expect(overlay).toContain("clearPeopleFeedScroll");
    expect(overlay).toContain("list.clientHeight > 0");
    expect(list).toContain("restorePeopleFeedScroll");
    expect(list).toContain("rememberPeopleFeedScroll");
  });

  it("does not recenter Plans while scrolling, and leaves Group and Duo restore alone", () => {
    expect(plans).not.toContain("scrollToId=");
    expect(plans).not.toContain("scrollIntoView");
    expect(groups).toContain('scrollRestoreToken="groups-feed-mount"');
    expect(plans).not.toContain("MatchDeckCarousel");
  });

  it("keeps the hidden-tab pagination gate", () => {
    const discoverLoad = overlay.slice(
      overlay.indexOf('loadMorePlaceholder="discover"'),
      overlay.indexOf("onRowVisible={handleFeedRowVisible}")
    );
    expect(discoverLoad).toContain("!isPeopleTabVisible");
    expect(plans).toContain("if (!isPeopleTabVisible) return");
  });

  it("Phase 3E: Combined/Today reuse PeopleFeedList restore gates", () => {
    expect(combined).toContain("tryPeopleFeedScrollRestore");
    expect(today).toContain("tryPeopleFeedScrollRestore");
    expect(combined).toContain("hiddenFeedRef");
    expect(today).toContain("hiddenFeedRef");
    expect(list).toContain("pendingScrollRestoreRef");
    expect(combined).not.toContain(
      "[deck.events.rows.length, deck.plans.rows.length, scrollMemoryKey, scrollResetKey]"
    );
    expect(today).not.toContain(
      "[deck.events.rows.length, deck.plans.rows.length, scrollMemoryKey, scrollResetKey]"
    );
  });

  it("constrains only the photo scroller and keeps swipe and keys", () => {
    expect(photos).toContain('data-people-discover-photo-strip="true"');
    expect(photos).toContain("minWidth: 0");
    expect(photos).toContain("[scrollbar-width:none]");
    expect(photos).toContain("onPointerDown");
    expect(photos).toContain('e.key === "ArrowLeft"');
    expect(photos).toContain('touchAction: "pan-y"');
    expect(page).not.toContain("people-discover-photo-strip");
  });
});
