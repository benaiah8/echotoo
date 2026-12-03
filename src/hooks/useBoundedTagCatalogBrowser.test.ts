import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_INTEREST_STATIC_TAG_VOCABULARY } from "../lib/homeInterestTagCatalog";
import { formatBoundedTagUseCount } from "../lib/boundedTagCatalog";
import { mergeStaticStarterEntries } from "./useBoundedTagCatalogBrowser";
import {
  canSatisfyTagQueryFromCachedPopular,
  filterBoundedTagCatalogLocally,
  normalizeBoundedTagCatalogQuery,
} from "../api/services/boundedTagCatalog";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("bounded tag catalog browser helpers (Phase 4D.5)", () => {
  it("merges static starters without fabricating nonzero counts", () => {
    const merged = mergeStaticStarterEntries([
      { tag: "music", useCount: 60 },
      { tag: "beach", useCount: 0 },
    ]);
    expect(merged.find((e) => e.tag === "music")?.useCount).toBe(60);
    expect(merged.find((e) => e.tag === "beach")?.useCount).toBe(0);
    const outdoors = merged.find((e) => e.tag === "outdoors");
    expect(outdoors?.useCount).toBeNull();
    expect(merged.length).toBeGreaterThanOrEqual(
      HOME_INTEREST_STATIC_TAG_VOCABULARY.length
    );
  });

  it("formats counts 0 / 1 / 99 / 99+ and keeps unknown null", () => {
    expect(formatBoundedTagUseCount(0)).toBe("0");
    expect(formatBoundedTagUseCount(1)).toBe("1");
    expect(formatBoundedTagUseCount(99)).toBe("99");
    expect(formatBoundedTagUseCount(120)).toBe("99+");
    expect(formatBoundedTagUseCount(null)).toBeNull();
    expect(formatBoundedTagUseCount(undefined)).toBeNull();
  });

  it("local search supports Amharic and does not imply server search when popular hits", () => {
    const popular = [
      { tag: "coffee", useCount: 45 },
      { tag: "ቡና", useCount: 2 },
      { tag: "music", useCount: 60 },
    ];
    expect(filterBoundedTagCatalogLocally(popular, "ቡ")).toEqual([
      { tag: "ቡና", useCount: 2 },
    ]);
    expect(canSatisfyTagQueryFromCachedPopular(popular, "cof")).toBe(true);
    expect(canSatisfyTagQueryFromCachedPopular(popular, "yoga")).toBe(false);
    expect(normalizeBoundedTagCatalogQuery("#Music")).toBe("music");
  });

  it("static-only filler tags must not count as server-popular satisfaction", () => {
    // Server popular top window may omit zero starters; fillers are client-only.
    const serverPopular = [
      { tag: "music", useCount: 60 },
      { tag: "coffee", useCount: 45 },
    ];
    const withFillers = mergeStaticStarterEntries(serverPopular);
    expect(withFillers.some((e) => e.tag === "beach")).toBe(true);
    expect(canSatisfyTagQueryFromCachedPopular(serverPopular, "beach")).toBe(
      false
    );
    expect(canSatisfyTagQueryFromCachedPopular(withFillers, "beach")).toBe(
      true
    );
  });
});

describe("Phase 4D.5 UI wiring contracts", () => {
  it("Create overlay uses shared browser, counts, and preserves 4C.2 UX", () => {
    const src = read(
      "src/components/create/CreateFinalizePublishTagsOverlay.tsx"
    );
    expect(src).toContain("useBoundedTagCatalogBrowser");
    expect(src).toContain("formatBoundedTagUseCount");
    expect(src).toContain('data-create-publish-tags-slots="true"');
    expect(src).toContain('data-create-publish-tags-mode="search"');
    expect(src).toContain('data-create-publish-tags-primary="true"');
    expect(src).toContain("assertCreatePostTagsForPublish");
    expect(src).not.toContain("getAvailableTags");
    expect(src).not.toContain("getHomeInterestTagCatalog");
  });

  it("Home Preferences + Category share the bounded browser (one catalog)", () => {
    const prefs = read("src/components/home/HomeInterestsFilterSection.tsx");
    const category = read("src/components/home/HomeShowOnlyFilterSection.tsx");
    expect(prefs).toContain("useBoundedTagCatalogBrowser");
    expect(category).toContain("useBoundedTagCatalogBrowser");
    expect(prefs).toContain("formatBoundedTagUseCount");
    expect(category).toContain("formatBoundedTagUseCount");
    expect(prefs).toContain("interestedTags");
    expect(prefs).toContain("excludedTags");
    expect(prefs).not.toMatch(/\bgetAvailableTags\s*\(/);
    expect(category).not.toMatch(/\bgetAvailableTags\s*\(/);
    // Single shared browser for Interested/Not Interested (no dual fetch APIs)
    expect(prefs).not.toContain("loadPopularBoundedTagCatalog");
    expect(prefs).not.toContain("searchBoundedTagCatalog");
  });

  it("hook prevents per-keystroke spam via debounce + local-first search", () => {
    const hook = read("src/hooks/useBoundedTagCatalogBrowser.ts");
    expect(hook).toContain("serverSearchDebounceMs");
    expect(hook).toContain("canSatisfyTagQueryFromCachedPopular");
    expect(hook).toContain("searchGenRef");
    expect(hook).toContain("loadPopularBoundedTagCatalog");
    expect(hook).toContain("searchBoundedTagCatalog");
    expect(hook).toContain("mergeStaticStarterEntries");
    expect(hook).not.toContain("getAvailableTags");
    expect(hook).not.toContain("setInterval");
    expect(hook).not.toContain("channel(");
  });

  it("does not touch Home Feed ranking modules", () => {
    const overlay = read(
      "src/components/create/CreateFinalizePublishTagsOverlay.tsx"
    );
    const prefs = read("src/components/home/HomeInterestsFilterSection.tsx");
    const category = read("src/components/home/HomeShowOnlyFilterSection.tsx");
    const hook = read("src/hooks/useBoundedTagCatalogBrowser.ts");
    for (const src of [overlay, prefs, category, hook]) {
      expect(src).not.toContain("getPublicFeed");
      expect(src).not.toContain("get_feed_with_related_data");
      expect(src).not.toContain("ProgressiveFeed");
      expect(src).not.toContain("HomePostsSection");
    }
  });
});
