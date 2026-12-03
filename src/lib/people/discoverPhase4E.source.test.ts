/**
 * Phase 4E — media responsiveness & presentation ownership (source contracts).
 * Define before / with implementation.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("Phase 4E media / presentation ownership (source)", () => {
  const track = read("components/people/DiscoverFeedPhotoTrack.tsx");
  const media = read("components/people/PeopleCandidateMedia.tsx");
  const planCard = read("components/people/PeopleOpenPlanFeedCard.tsx");
  const focusHook = read("hooks/usePeopleDiscoverAppearanceFocus.ts");
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const overlay = read("pages/people/MatchDeckOverlay.tsx");
  const debug = read("lib/people/discoverLoadPresentationDebug.ts");
  const combinedHook = read("hooks/useCombinedDiscoverCandidates.ts");
  const pairUp = read("hooks/usePairUpCandidates.ts");

  it("1. Discover track avoids neighbors.current slot remount keys; preserves ready paths", () => {
    expect(track).not.toContain("key={`${neighbors.current}-${slot}-${path}`}");
    expect(track).toContain("key={discoverTrackSlotKey(slot, path)}");
    expect(track).toContain("pathPaintReady");
    expect(track).toContain("resolveDiscoverTrackFrontPaintReady");
  });

  it("2. feedLayout Plan decode without flipping isCurrent", () => {
    expect(planCard).toContain("isCurrent={isCurrent}");
    expect(planCard).toContain("decodeFrontWhenMounted");
    expect(media).toContain("decodeFrontWhenMounted");
    expect(media).toContain("ensureMountedPhotoDecoded");
    // Plans stay isCurrent false at Combined/Today call sites.
    expect(combined).toMatch(
      /PeopleOpenPlanFeedCard[\s\S]*?isCurrent=\{false\}/
    );
  });

  it("3. focus skips contentCount reconcile while Combined staging", () => {
    expect(focusHook).toContain("suspendContentCountReconcile");
    expect(combined).toContain("suspendContentCountReconcile");
    expect(combined).toContain("staged.stagingActive");
  });

  it("4. Combined RPC owns presentation — Overlay staging gated off", () => {
    expect(overlay).toContain("combinedRpcOwnsDiscoverPresentation");
    expect(overlay).toContain("overlayDiscoverStagingScope");
    expect(overlay).toContain(
      "isDiscoverScope: overlayDiscoverStagingScope"
    );
  });

  it("5. load-present diagnostics are surface-scoped (ownership, not tags only)", () => {
    expect(debug).toContain("DiscoverLoadPresentSurface");
    expect(debug).toContain("surfaceState");
    expect(debug).toContain('combined: emptyLane()');
    expect(combinedHook).toContain('COMBINED_LOAD_SURFACE = "combined"');
    expect(pairUp).toContain('PAIR_UP_LOAD_SURFACE = "pair_up"');
    expect(combined).toContain('surface: "combined"');
    expect(overlay).toContain('surface: "discover"');
  });
});
