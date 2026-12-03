/**
 * Lifecycle Step B: Group Up / Open Plans automatic pagination suspends when People is hidden.
 * Soft-stale refresh remains gated in the candidate hooks (Fix 1).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("People Plans/Groups pagination suspend (Step B)", () => {
  const plans = read("pages/people/OpenPlanDeckBody.tsx");
  const groups = read("pages/people/GroupUpDeckBody.tsx");
  const openHook = read("hooks/useOpenPlanCandidates.ts");
  const groupHook = read("hooks/useGroupUpCandidates.ts");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const pairUp = read("hooks/usePairUpCandidates.ts");

  it("Open Plans gates prefetch and scroll onLoadMore on People visibility", () => {
    expect(plans).toContain('useTabActive("people")');
    expect(plans).toContain('const isPeopleTabVisible = useTabActive("people")');
    expect(plans).toMatch(
      /if \(!isPeopleTabVisible\) return;[\s\S]*?deck:\s*"openPlanDeckBody"/
    );
    expect(plans).toContain("isPeopleTabVisible,");
    expect(plans).toContain(
      "if (!isPeopleTabVisible || loadMoreInFlight || !hasMore) return"
    );
  });

  it("Group Up gates prefetch and scroll onLoadMore on People visibility", () => {
    expect(groups).toContain('useTabActive("people")');
    expect(groups).toContain('const isPeopleTabVisible = useTabActive("people")');
    expect(groups).toMatch(
      /if \(!isPeopleTabVisible\) return;[\s\S]*?deck:\s*"groupUpDeckBody"/
    );
    expect(groups).toContain("isPeopleTabVisible,");
    expect(groups).toContain(
      "if (!isPeopleTabVisible || loadMoreInFlight || !hasMore) return"
    );
  });

  it("soft-stale remains peopleActive-gated; hooks stay enabled independently", () => {
    expect(openHook).toContain("if (!peopleActive) return;");
    expect(groupHook).toContain("if (!peopleActive) return;");
    expect(openHook).not.toMatch(/enabled:\s*peopleActive/);
    expect(groupHook).not.toMatch(/enabled:\s*peopleActive/);
    expect(openHook).toContain("hardRefresh");
    expect(groupHook).toContain("hardRefresh");
  });

  it("Discover/Duo Step A visibility gates remain intact", () => {
    expect(overlay).toContain("if (!isPeopleTabVisible) return;");
    expect(overlay).toContain('loadMorePlaceholder="discover"');
    expect(pairUp).toContain('useTabActive("people")');
    expect(pairUp).toContain("if (!peopleActive) return;");
  });

  it("manual refresh APIs remain available on Plans/Groups decks", () => {
    expect(plans).toContain("refresh");
    expect(groups).toContain("refresh");
    expect(plans).toContain("void loadMore()");
    expect(groups).toContain("void loadMore()");
  });
});
