/**
 * Phase 4C Combined progressive rendering — source contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("Phase 4C Combined progressive rendering (source)", () => {
  const body = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const helpers = read("lib/people/combinedDiscoverStagedPresentation.ts");
  const hook = read("hooks/useDiscoverStagedPresentation.ts");
  const presentation = read("lib/people/combinedDiscoverPresentation.ts");

  it("1. reuses Discover staging hook behind Combined DEV gate", () => {
    expect(helpers).toContain("VITE_COMBINED_STAGED_PRESENT");
    expect(helpers).toContain("isCombinedDiscoverStagedPresentationEnabled");
    expect(body).toContain("useDiscoverStagedPresentation");
    expect(body).toContain("stagedFlagEnabled: combinedStagedFlagOn");
    expect(body).toContain("toCombinedStagedRows");
    expect(body).toContain("fromCombinedStagedRows");
    expect(hook).toContain("stagedFlagEnabled?: boolean");
  });

  it("2. presents from staged prefix; grouping stays on presentCombinedDiscoverItems", () => {
    expect(body).toContain("presentCombinedDiscoverItems(presentedRpcItems)");
    expect(presentation).toContain("group consecutive Events only");
    expect(presentation).toContain("Plans break");
  });

  it("3. gates settle-rearm / loadMore while presented lags accepted", () => {
    expect(body).toContain("shouldGateCombinedRpcPaginationForStaging");
    expect(helpers).toContain("shouldGateCombinedRpcPaginationForStaging");
    expect(body).toContain("rpcContentCountRef.current = rpcMode ? staged.presentedCount");
  });

  it("4. keeps two pagination placeholders + presentation-pending attr", () => {
    expect(body).toContain('data-people-combined-pagination-rows="2"');
    expect(body).toContain("rows={1}");
    expect(body).toContain("data-people-combined-presentation-pending");
    expect(body).toContain("showRpcPaginationSkeleton");
  });

  it("5. does not alter ranking SQL or Home ProgressiveFeed", () => {
    expect(body).not.toContain("ProgressiveFeed");
    expect(body).not.toContain("list_discover_pair_up_candidates");
    expect(helpers).not.toContain("supabase");
  });
});
