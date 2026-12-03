/**
 * Combined Discover Architecture B — default ON, explicit rollback.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PEOPLE_COMBINED_DISCOVER_RPC_ENABLED,
  peopleCombinedDiscoverRpcEnabledFor,
} from "../featureFlags";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), "src", rel), "utf8");
}

describe("Combined Discover RPC flag", () => {
  it("defaults on for dev, test, and production unless explicitly disabled", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(PEOPLE_COMBINED_DISCOVER_RPC_ENABLED).toBe(true);
    const flags = read("lib/featureFlags.ts");
    expect(flags).toContain("peopleCombinedDiscoverRpcEnabledFor");
    expect(flags).toContain(
      "import.meta.env.VITE_PEOPLE_COMBINED_DISCOVER_RPC"
    );
    expect(flags).toContain("VITE_PEOPLE_COMBINED_DISCOVER_RPC=false");
    expect(flags).not.toContain("VITE_PEOPLE_COMBINED_DISCOVER_RPC_LOCAL");
    for (const raw of [undefined, "", "1", "true", "falsey", true]) {
      expect(peopleCombinedDiscoverRpcEnabledFor(raw)).toBe(true);
    }
    expect(peopleCombinedDiscoverRpcEnabledFor("false")).toBe(false);
    expect(peopleCombinedDiscoverRpcEnabledFor("0")).toBe(false);
    expect(peopleCombinedDiscoverRpcEnabledFor(false)).toBe(false);
    expect(peopleCombinedDiscoverRpcEnabledFor(0)).toBe(false);
  });

  it("keeps dual-deck Combined wiring when the constant is off", () => {
    const page = read("pages/people/PeoplePage.tsx");
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    const body = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    expect(page).toContain("useCombinedDiscoverCandidates");
    expect(page).toContain("enabled: PEOPLE_COMBINED_DISCOVER_RPC_ENABLED");
    expect(page).toMatch(
      /\(\)\s*=>\s*!PEOPLE_COMBINED_DISCOVER_RPC_ENABLED/
    );
    expect(overlay).toContain("PEOPLE_COMBINED_DISCOVER_RPC_ENABLED");
    expect(overlay).toContain("onRequestOpenPlansMount()");
    expect(overlay).toContain(
      "feed === \"combined\" && !combinedUsesRpc"
    );
    expect(overlay).toContain("if (!combinedUsesRpc)");
    expect(overlay).toContain("combinedDiscoverRef");
    expect(overlay).toContain("await deck.hardRefresh()");
    expect(overlay).toContain("PEOPLE_COMBINED_DISCOVER_RPC_ENABLED");
    expect(body).toContain("rpcMode");
    expect(body).toContain("const wantEvents = Boolean(");
    expect(body).toContain("const wantPlans = Boolean(");
    expect(body).toContain("events.onLoadMore()");
    expect(body).toContain("plans.onLoadMore()");
  });

  it("isolates Combined RPC from standalone Events/Plans service paths", () => {
    const combined = read("api/services/discoverCombined.ts");
    const pairUp = read("api/services/pairUp.ts");
    const openPlans = read("api/services/openPlans.ts");
    expect(combined).toContain("list_combined_discover_candidates");
    expect(pairUp).not.toContain("list_combined_discover_candidates");
    expect(openPlans).not.toContain("list_combined_discover_candidates");
    expect(pairUp).toContain("list_discover_pair_up_candidates");
    expect(openPlans).toContain("list_open_plan_candidates");
  });
});
