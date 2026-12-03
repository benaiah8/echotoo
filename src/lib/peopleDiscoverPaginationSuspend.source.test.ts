/**
 * Lifecycle Step A: Discover automatic pagination suspends while People is hidden.
 * Soft deck revalidation stays on usePairUpCandidates peopleActive gates.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("People Discover pagination suspend (Step A)", () => {
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const pairUp = read("hooks/usePairUpCandidates.ts");
  const feedList = read("components/people/PeopleFeedList.tsx");
  const tab = read("router/PersistentTabContainer.new.tsx");

  it("useTabActive(people) is false when Create covers tabs", () => {
    expect(tab).toContain("if (covered) return false;");
    expect(tab).toContain('tabsCovered?: boolean');
    expect(overlay).toContain('useTabActive("people")');
    expect(overlay).toContain("const isPeopleTabVisible = useTabActive(\"people\")");
  });

  it("near-end prefetch does not start while People is inactive", () => {
    const prefetchIdx = overlay.indexOf("deck:prefetchTrigger");
    expect(prefetchIdx).toBeGreaterThan(0);
    const prefetchBlock = overlay.slice(
      overlay.lastIndexOf("useEffect(() => {", prefetchIdx),
      prefetchIdx
    );
    expect(prefetchBlock).toContain("if (!isPeopleTabVisible) return;");
    expect(overlay).toContain("isPeopleTabVisible,");
    expect(overlay).toMatch(
      /isPeopleTabVisible,\s*[\s\S]*?loadMore,\s*[\s\S]*?loadMoreInFlight/
    );
  });

  it("Discover scroll onLoadMore is gated on People visibility", () => {
    const discoverList = overlay.slice(
      overlay.indexOf('loadMorePlaceholder="discover"'),
      overlay.indexOf("</PeopleFeedList>")
    );
    expect(discoverList).toContain("!isPeopleTabVisible");
    expect(discoverList).toContain("onLoadMore={() => {");
    expect(discoverList).toContain("void loadMore()");
  });

  it("soft revalidate remains peopleActive-gated; loadMore API unchanged", () => {
    expect(pairUp).toContain('useTabActive("people")');
    expect(pairUp).toContain("if (!peopleActive) return;");
    expect(pairUp).toContain("if (!peopleActiveRef.current) return;");
    expect(pairUp).toContain("const loadMore = useCallback(async () => {");
    // Hook stays enabled while People is hidden — Step A does not disable Discover.
    expect(pairUp).not.toMatch(/enabled:\s*peopleActive/);
  });

  it("PeopleFeedList still owns scroll near-end; parent supplies the gate", () => {
    expect(feedList).toContain("tryLoadMore");
    expect(feedList).toContain("PEOPLE_DECK_PREFETCH_REMAINING");
    expect(feedList).not.toContain("useTabActive");
  });

  it("manual hard refresh / PTR wiring remains available on overlay", () => {
    expect(overlay).toContain("hardRefreshPeopleDeckScope");
    expect(overlay).toContain("PeoplePullRefreshIndicator");
    expect(overlay).not.toContain("useHomePullToRefresh");
  });
});
