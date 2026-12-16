/**
 * Phase 4B Combined loading efficiency — source contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("Phase 4B Combined loading efficiency (source)", () => {
  const page = read("pages/people/PeoplePage.tsx");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const body = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const api = read("api/services/discoverCombined.ts");
  const hook = read("hooks/useCombinedDiscoverCandidates.ts");
  const cache = read("lib/combinedDiscoverCache.ts");
  const discoverSkel = read("components/people/PeopleDiscoverFeedSkeleton.tsx");
  const plansSkel = read("components/people/PeoplePlansGroupsFeedSkeleton.tsx");

  it("1. defers Events pair-up while Combined RPC is the default feed", () => {
    expect(page).toMatch(
      /useState\(\s*\(\)\s*=>\s*!PEOPLE_COMBINED_DISCOVER_RPC_ENABLED\s*\)/
    );
    expect(page).toContain("enabled: PEOPLE_COMBINED_DISCOVER_RPC_ENABLED");
    expect(page).toContain("enabled: discoverOpened");
    expect(overlay).toContain("if (!combinedUsesRpc)");
    expect(overlay).toContain("onRequestDiscoverMount()");
    expect(overlay).toContain(
      "Combined RPC owns its feed — do not warm standalone Events pair-up"
    );
    expect(overlay).toContain("combinedOwnsColdDiscover");
  });

  it("2. Combined page-0 cache mirrors pair-up TTL / force / window keys", () => {
    expect(cache).toContain("combined_discover_deck:");
    expect(cache).toContain("COMBINED_DISCOVER_DECK_SOFT_STALE_MS = 30_000");
    expect(cache).toContain("const TTL_MS = 120_000");
    expect(api).toContain("getCachedCombinedDiscoverDeck");
    expect(api).toContain("setCachedCombinedDiscoverDeck");
    expect(api).toContain("force === true");
    expect(api).toContain("fromCache: true");
    expect(api).toContain("combinedDiscoverRankingCacheKey");
    expect(hook).toContain("force: true");
    expect(hook).toContain(
      "discoverScopeChangeBypassesCache(previousScope, discoveryScope)"
    );
    expect(hook).toContain("isCombinedDiscoverDeckSoftStale");
    expect(hook).toContain("invalidateCombinedDiscoverDeck");
  });

  it("3. RPC pagination footer is exactly two placeholder rows total", () => {
    expect(body).toContain('data-people-combined-pagination-rows="2"');
    expect(body).toContain("<PeopleDiscoverFeedSkeleton variant=\"pagination\" rows={1} />");
    expect(body).toContain("rows={1}");
    expect(discoverSkel).toContain("rows?: number");
    expect(plansSkel).toContain("rows?: number");
    const noteRows = body.match(
      /<PeopleDiscoverFeedSkeleton variant="pagination" rows=\{1\} \/>/g
    );
    expect(noteRows?.length).toBe(4);
    const dualFooterAt = body.indexOf(
      'data-people-combined-section-end="plans"'
    );
    expect(dualFooterAt).toBeGreaterThan(-1);
    expect(body.indexOf("PeoplePlansGroupsFeedSkeleton", dualFooterAt)).toBe(-1);
    expect(body.indexOf('data-people-combined-pagination-rows="2"', dualFooterAt)).toBeGreaterThan(
      dualFooterAt
    );
  });

  it("4. Combined hooks into discoverLoadPresentationDebug", () => {
    expect(hook).toContain("noteDiscoverLoadRequestStart");
    expect(hook).toContain("noteDiscoverLoadCacheHit");
    expect(hook).toContain("noteDiscoverLoadRpcComplete");
    expect(hook).toContain("noteDiscoverLoadCandidatesAccepted");
    expect(hook).toContain("noteDiscoverLoadCandidatesDiscarded");
    expect(hook).toContain("noteDiscoverLoadGenerationBump");
    expect(body).toContain("noteDiscoverLoadReactCommit");
    expect(body).toContain("noteDiscoverLoadSkeleton");
  });

  it("5. inactive loadMore and segment switch paths remain", () => {
    expect(hook).toContain("if (!peopleActiveRef.current) return");
    expect(overlay).toContain('feed === "combined" && PEOPLE_COMBINED_DISCOVER_RPC_ENABLED');
    expect(page).toContain("onRequestDiscoverMount");
  });
});
