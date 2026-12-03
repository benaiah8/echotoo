/**
 * P3B: filtered/search Home prune mounted DOM without cycle wrap.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HOME_FEED_MAX_MOUNTED_ITEMS,
  HOME_FEED_PRUNE_TO_ITEMS,
} from "./homeFeedConstants";
import { pruneMountedHomeFeedItems } from "./homeFeedCycle";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Home mounted prune P3B (source)", () => {
  const feed = read("components/ProgressiveFeed.tsx");
  const home = read("pages/HomePage.tsx");
  const section = read("sections/home/HomePostsSection.tsx");
  const p1a = read("lib/progressiveFeedScrollSpeedGate.source.test.ts");
  const p1b = read("lib/homeScrollChromeSuspend.source.test.ts");

  it("defaults enableMountedPrune to continuousCycling and decouples prune from wrap", () => {
    expect(feed).toContain("enableMountedPrune?: boolean");
    expect(feed).toContain(
      "enableMountedPrune !== undefined ? enableMountedPrune : continuousCycling"
    );
    expect(feed).toContain("if (!shouldPruneMounted) return merged");
    expect(feed).toContain("pruneMountedHomeFeedItems");
    expect(feed).toMatch(
      /continuousCycling\s*&&\s*typeof onCycleWrap === "function"/
    );
  });

  it("Home browse always enables mounted prune; cycle wrap stays default-All only", () => {
    expect(home).toContain("enableMountedPrune");
    expect(home).toContain("continuousCycling={browseIsTrueDefaultAll}");
    expect(home).toMatch(
      /onCycleWrap=\{\s*browseIsTrueDefaultAll\s*\?\s*wrapTrueDefaultAllCycle\s*:\s*undefined\s*\}/
    );
  });

  it("Home search posts enable mounted prune without continuousCycling", () => {
    const searchBlock = home.slice(
      home.indexOf("home-posts-search-"),
      home.indexOf("home-posts-search-") + 1200
    );
    expect(searchBlock).toContain("enableMountedPrune");
    expect(searchBlock).not.toContain("continuousCycling={true}");
    expect(searchBlock).not.toContain("onCycleWrap");
  });

  it("HomePostsSection forwards enableMountedPrune", () => {
    expect(section).toContain("enableMountedPrune?: boolean");
    expect(section).toContain("enableMountedPrune={enableMountedPrune}");
  });

  it("prune thresholds unchanged and pagination offset is backend-driven", () => {
    expect(HOME_FEED_MAX_MOUNTED_ITEMS).toBe(90);
    expect(HOME_FEED_PRUNE_TO_ITEMS).toBe(75);
    const long = Array.from({ length: 100 }, (_, i) => ({ id: `p-${i}` }));
    const { items, prunedCount } = pruneMountedHomeFeedItems(long);
    expect(items).toHaveLength(75);
    expect(prunedCount).toBe(25);
    expect(feed).toContain("loadItems(offsetRef.current, actualPageSize)");
    expect(feed).toContain("backendConsumed = consumedOffset");
    expect(feed).toContain("pendingPruneScrollAdjustRef");
  });

  it("preserves P1A/P1B contracts in tree", () => {
    expect(feed).toMatch(
      /enableScrollSpeedAware:\s*Boolean\(isVisible\)\s*&&\s*enableVirtualScrolling/
    );
    expect(home).toContain("enabled: isHomeTabActive");
    expect(p1a).toContain("enableScrollSpeedAware");
    expect(p1b).toContain("isHomeTabActive");
  });
});
