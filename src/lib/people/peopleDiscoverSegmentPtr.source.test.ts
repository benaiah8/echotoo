/**
 * A1: Combined / Today PTR must return a thenable that settles with the
 * existing deck refresh — not void + scrollResetKey alone.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("People Discover Combined/Today PTR settle (A1)", () => {
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
  const ptr = read("hooks/useHomePullToRefresh.ts");
  const helper = read("lib/people/peopleDiscoverSegmentPtrCommit.ts");

  it("Combined and Today PTR onCommit return runPeopleDiscoverSegmentPtrCommit", () => {
    expect(overlay).toContain("runPeopleDiscoverSegmentPtrCommit");
    expect(overlay).toContain("commitCombinedDiscoverPtr");
    expect(overlay).toContain("commitTodayDiscoverPtr");
    expect(overlay).toContain("return commitTodayDiscoverPtr()");
    expect(overlay).toContain("return commitCombinedDiscoverPtr()");
    expect(overlay).toContain("runCombinedDiscoverRefresh");
    expect(overlay).toContain("eventsDeck.hardRefresh()");
    expect(overlay).toContain("plansDeck.hardRefresh()");
    expect(overlay).toContain("bindTodayPtrRefresh");
  });

  it("PTR hook still ends refreshing UI when onCommit is thenable", () => {
    expect(ptr).toContain("isThenable");
    expect(ptr).toContain("Promise.resolve(commitResult).finally");
    expect(ptr).toContain("scheduleEndRefreshingUi");
  });

  it("helper awaits existing refresh and swallows failures for spinner release", () => {
    expect(helper).toContain("await input.runRefresh()");
    expect(helper).toContain("catch");
    expect(helper).not.toContain("setTimeout");
    expect(helper).not.toContain("hardRefreshPeopleDeckScope");
  });

  it("Combined body does not start a second refresh from scrollResetKey", () => {
    expect(combined).not.toMatch(/scrollResetKey[\s\S]{0,200}onRefresh/);
    expect(combined).not.toContain("refreshEventsRef");
    expect(combined).toContain(
      "Combined PTR awaits hardRefresh"
    );
  });

  it("Today registers deck.refresh and does not refresh solely from scrollResetKey", () => {
    expect(today).toContain("bindPtrRefresh");
    expect(today).toContain("deckRefreshRef.current(sectionsRef.current)");
    expect(today).not.toContain("void deck.refresh(sectionsRef.current)");
    expect(today).toContain("PTR awaits bindPtrRefresh");
  });

  it("header / tab refresh reuse the same Combined and Today commit paths", () => {
    expect(overlay).toContain("void commitTodayDiscoverPtr()");
    expect(overlay).toContain("void commitCombinedDiscoverPtr()");
  });
});
