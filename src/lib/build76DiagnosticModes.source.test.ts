import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Build 76 matched diagnostic controls", () => {
  it("keeps experimental modes off Minimal, All Off, and Home parking", () => {
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const minimalStart = diagnostics.indexOf(
      "export function isMinimalMediaIsolationMode",
    );
    const minimalEnd = diagnostics.indexOf(
      "export function isHostInertIsolationMode",
      minimalStart,
    );
    const sharedStart = diagnostics.indexOf(
      "export function isSharedPostIsolationMode",
    );
    const sharedEnd = diagnostics.indexOf(
      "export function isHomeInnerScrollIsolationMode",
      sharedStart,
    );
    const allOffStart = diagnostics.indexOf(
      "export function isHomeAllOffFamilyIsolationMode",
    );
    const allOffEnd = diagnostics.indexOf(
      "export function isHomeRailsOffIsolationMode",
      allOffStart,
    );
    for (const mode of [
      "corrected-feed-media-key-details-simplified",
      "corrected-feed-media-staged-append",
      "corrected-feed-media-bounded-residency",
    ]) {
      expect(diagnostics.slice(minimalStart, minimalEnd)).not.toContain(mode);
      expect(diagnostics.slice(sharedStart, sharedEnd)).not.toContain(mode);
      expect(diagnostics.slice(allOffStart, allOffEnd)).not.toContain(mode);
    }
  });

  it("changes only Key Details infrastructure in the simplified control", () => {
    const post = read("src/components/Post.tsx");
    const flat = read("src/components/PostV4KeyDetailsFlat.tsx");
    const feed = read("src/components/PostV4KeyDetailsFeed.tsx");
    expect(post).toContain("keyDetailsScrollerEnabled");
    expect(flat).toContain('data-key-details-flat="true"');
    expect(flat).not.toContain("overflow-x-auto");
    expect(flat).not.toContain("new ResizeObserver");
    expect(flat).not.toContain("addEventListener");
    expect(feed).toContain('data-key-details-scroller="true"');
    expect(feed).toContain("new ResizeObserver");
  });

  it("reuses Home staged settlement for continuation append chunks", () => {
    const progressive = read("src/components/ProgressiveFeed.tsx");
    expect(progressive).toContain("planHomeFeedContinuationAppendChunks");
    expect(progressive).toContain("isStagedAppendIsolationMode");
    expect(progressive).toContain("continuation: true");
    expect(progressive).toContain("shouldApplyStagedItemsAppend");
    expect(progressive).toContain("consumeStagedPresentationSettlement");
  });

  it("scopes bounded residency to list ProgressiveImage callers", () => {
    const image = read("src/components/ui/ProgressiveImage.tsx");
    const surface = read("src/components/PublishedMediaSurface.tsx");
    const carousel = read("src/components/MediaCarousel.tsx");
    expect(image).toContain("boundedResidency");
    expect(image).toContain("shouldReleaseBoundedMedia");
    expect(surface).toContain("boundedResidency={boundedResidency}");
    expect(surface).toContain("isListMediaResidencyIsolationMode");
    expect(carousel).toContain("listSurface &&");
    expect(carousel).toContain("boundedResidency={boundedResidency}");
  });

  it("records settled population counts without private content", () => {
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const progressive = read("src/components/ProgressiveFeed.tsx");
    expect(diagnostics).toContain("noteFeedPopulationSnapshot");
    expect(diagnostics).toContain("keyDetailsObservers");
    expect(diagnostics).toContain("pagerSlideCount");
    expect(progressive).toContain('"continuation_commit"');
    expect(progressive).toContain("noteFeedPopulationSnapshot");
  });
});
