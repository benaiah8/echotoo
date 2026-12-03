/**
 * P0: Hidden Home progressive rails — visibility wiring + engagement deferral.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("ProgressiveHorizontalRail hidden engagement", () => {
  const rail = read("components/ProgressiveHorizontalRail.tsx");
  const postsSection = read("sections/home/HomePostsSection.tsx");
  const hangout = read("sections/home/HomeHangoutSection.tsx");
  const helper = read("lib/hiddenFeedEngagementPatches.ts");
  const realtime = read("lib/postEngagementRealtime.ts");
  const feed = read("components/ProgressiveFeed.tsx");
  const deadlock = read("lib/progressiveFeedPaginationDeadlock.source.test.ts");

  it("1. injected HomeHangoutSection rails receive isVisible", () => {
    const injects = [
      ...postsSection.matchAll(/<HomeHangoutSection[\s\S]*?\/>/g),
    ].map((m) => m[0]);
    expect(injects.length).toBeGreaterThanOrEqual(1);
    for (const block of injects) {
      if (!block.includes("useProgressiveLoading={true}")) continue;
      expect(block).toContain("isVisible={isVisible}");
    }
  });

  it("2–4. hidden deferral, visible immediate path, flush on show", () => {
    expect(rail).toContain("enqueueHiddenEngagementPatch");
    expect(rail).toContain(
      "!isVisibleRef.current && isEngagementOnlyPostPatch(patch)"
    );
    expect(rail).toContain("flushHiddenEngagementPatchesToItems");
    expect(rail).toMatch(/wasVisibleForEngagementRef/);
    // Visible path still setItems via applyPostPatch when not deferred
    expect(rail).toContain("applyPostPatch(item as Record<string, unknown>, patch)");
  });

  it("5–6. delete/block immediate; privacy stays non-deferred via helper", () => {
    expect(rail).toContain("deleteHiddenEngagementPendingPost");
    expect(rail).toContain("deleteHiddenEngagementPendingByAuthor");
    const deletedAt = rail.indexOf("onPostDeleted((postId) => {");
    expect(deletedAt).toBeGreaterThan(-1);
    expect(rail.slice(deletedAt, deletedAt + 220)).toContain(
      "deleteHiddenEngagementPendingPost"
    );
    expect(helper).toContain('"visibility"');
    expect(helper).toContain("IMMEDIATE_PATCH_KEYS");
  });

  it("7. fresh network/cache data drops pending for loaded ids", () => {
    expect(rail).toContain("dropHiddenEngagementPendingForIds");
    expect(rail).toMatch(
      /dropHiddenEngagementPendingForIds\([\s\S]*?newItems\.map/
    );
    expect(rail).toMatch(
      /dropHiddenEngagementPendingForIds\([\s\S]*?deduplicated\.map/
    );
  });

  it("8. unmount clears pending (account remount isolation)", () => {
    expect(rail).toContain(
      "clearHiddenEngagementPending(hiddenEngagementPendingRef.current)"
    );
  });

  it("9. empty rails still load when Home becomes visible", () => {
    expect(rail).toContain("if (!effectiveVisible) return;");
    expect(rail).toContain("}, [effectiveVisible]);");
    expect(hangout).toContain("isVisible={effectiveVisible}");
    expect(hangout).toContain(
      "feedHostVisible !== null ? feedHostVisible : isVisible"
    );
  });

  it("10–12. no Realtime/helper rewrite; ProgressiveFeed contracts remain", () => {
    expect(realtime.match(/supabase\.channel\(/g)?.length ?? 0).toBe(1);
    expect(feed).toContain("enqueueHiddenEngagementPatch");
    expect(deadlock).toContain("ProgressiveFeed pagination deadlock");
    // This change must not edit the shared helper API surface used by feed
    expect(helper).toContain("export function enqueueHiddenEngagementPatch");
    expect(helper).toContain("export function flushHiddenEngagementPatchesToItems");
  });
});
