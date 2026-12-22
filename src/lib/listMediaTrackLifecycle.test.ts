import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  commitListMediaTrackIndex,
  listMediaTrackNeighborIndices,
} from "./listMediaTrackGesture";

const root = path.resolve(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("list media track lifecycle contracts", () => {
  it("keeps pending destination stable relative to the settle-start index", () => {
    const start = 1;
    const snapNext = commitListMediaTrackIndex({
      currentIndex: start,
      count: 4,
      snap: "next",
      wrap: "none",
    });
    expect(snapNext).toBe(2);
    // A stale index change must not be used as the commit base.
    const wrongBase = commitListMediaTrackIndex({
      currentIndex: 3,
      count: 4,
      snap: "next",
      wrap: "none",
    });
    expect(wrongBase).not.toBe(snapNext);
  });

  it("exposes only adjacent neighbors for preparation", () => {
    expect(listMediaTrackNeighborIndices(1, 5, "none")).toEqual({
      prev: 0,
      current: 1,
      next: 2,
    });
  });

  it("ignores pointerdown while settling and commits via transitionend with fallback", () => {
    const track = read("src/components/ListMediaTrack.tsx");
    expect(track).toContain(
      "// People-style: ignore new touches while a commit is animating.",
    );
    expect(track).toContain('if (phaseRef.current === "settling") return;');
    expect(track).toContain("onTrackTransitionEnd");
    expect(track).toContain('propertyName !== "transform"');
    expect(track).toContain("finishSettle(generation, true)");
    expect(track).toContain("pendingDestinationRef");
    expect(track).toContain("settleGenerationRef");
    expect(track).not.toContain("clearSettleTimer();\n      recenter();");
  });

  it("does not park Corrected Feed Media under shared isolation Home parking", () => {
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const sharedStart = diagnostics.indexOf(
      "export function isSharedPostIsolationMode",
    );
    const sharedEnd = diagnostics.indexOf(
      "export function isHomeInnerScrollIsolationMode",
      sharedStart,
    );
    const sharedFn = diagnostics.slice(sharedStart, sharedEnd);
    expect(sharedFn).toContain("no-key-details-scroller");
    expect(sharedFn).not.toContain("corrected-feed-media");
    expect(sharedFn).not.toContain("corrected-feed-media-key-details-simplified");
    expect(sharedFn).not.toContain("corrected-feed-media-staged-append");
    expect(sharedFn).not.toContain("corrected-feed-media-bounded-residency");
    expect(sharedFn).not.toContain("original-swiper-feed");
  });

  it("records bounded list-media gesture diagnostics without private content", () => {
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    expect(diagnostics).toContain("export function noteListMediaGesture");
    expect(diagnostics).toContain("list_media_gesture");
    expect(diagnostics).toContain("lastListMediaGesture");
    const start = diagnostics.indexOf("export function noteListMediaGesture");
    const end = diagnostics.indexOf(
      "export function noteFeedStability",
      start,
    );
    const fn = diagnostics.slice(start, end);
    expect(fn).toContain("committedIndex");
    expect(fn).not.toContain("postId");
    expect(fn).not.toContain("mediaUrl");
    expect(fn).not.toContain("caption");
  });
});
