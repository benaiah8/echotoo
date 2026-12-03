import { describe, expect, it } from "vitest";
import { HOME_INTEREST_STATIC_TAG_VOCABULARY } from "./homeInterestTagCatalog";
import {
  BOUNDED_TAG_CATALOG_MAX_LIMIT,
  buildStaticBoundedTagCatalogFallback,
  canSatisfyTagQueryFromCachedPopular,
  clampBoundedTagCatalogLimit,
  filterBoundedTagCatalogLocally,
  formatBoundedTagUseCount,
  normalizeBoundedTagCatalogQuery,
  parseBoundedTagCatalogRows,
  sortBoundedTagCatalogEntries,
} from "./boundedTagCatalog";

describe("boundedTagCatalog helpers", () => {
  it("parses RPC rows and ignores invalid / fabricated shapes", () => {
    const entries = parseBoundedTagCatalogRows([
      { tag: "#Coffee", use_count: 12 },
      { tag: "music", use_count: 0 },
      { tag: "art", useCount: 3 },
      { tag: "bad", use_count: "nope" },
      { tag: "", use_count: 5 },
      null,
      { use_count: 1 },
      { tag: "Coffee", use_count: 99 }, // dup after normalize — kept first
    ]);
    expect(entries).toEqual([
      { tag: "coffee", useCount: 12 },
      { tag: "art", useCount: 3 },
      { tag: "music", useCount: 0 },
    ]);
  });

  it("formats counts: 0, 1, 99, 99+; unknown stays null", () => {
    expect(formatBoundedTagUseCount(0)).toBe("0");
    expect(formatBoundedTagUseCount(1)).toBe("1");
    expect(formatBoundedTagUseCount(99)).toBe("99");
    expect(formatBoundedTagUseCount(100)).toBe("99+");
    expect(formatBoundedTagUseCount(999)).toBe("99+");
    expect(formatBoundedTagUseCount(null)).toBeNull();
    expect(formatBoundedTagUseCount(undefined)).toBeNull();
  });

  it("supports Unicode/Amharic local search", () => {
    const entries = [
      { tag: "ቡና", useCount: 4 },
      { tag: "coffee", useCount: 2 },
      { tag: "food", useCount: 1 },
    ];
    expect(filterBoundedTagCatalogLocally(entries, "ቡ")).toEqual([
      { tag: "ቡና", useCount: 4 },
    ]);
    expect(filterBoundedTagCatalogLocally(entries, "#COFF")).toEqual([
      { tag: "coffee", useCount: 2 },
    ]);
  });

  it("local search returns all on empty query; no fabricated counts", () => {
    const entries = [
      { tag: "food", useCount: 2 },
      { tag: "party", useCount: null },
    ];
    expect(filterBoundedTagCatalogLocally(entries, "  ")).toEqual(entries);
    expect(filterBoundedTagCatalogLocally(entries, "party")[0].useCount).toBeNull();
  });

  it("clamps limit 1–64 and normalizes queries", () => {
    expect(clampBoundedTagCatalogLimit(0)).toBe(1);
    expect(clampBoundedTagCatalogLimit(100)).toBe(BOUNDED_TAG_CATALOG_MAX_LIMIT);
    expect(clampBoundedTagCatalogLimit(null)).toBe(48);
    expect(normalizeBoundedTagCatalogQuery("  #Food  ")).toBe("food");
    expect(normalizeBoundedTagCatalogQuery("#")).toBe("");
    expect(normalizeBoundedTagCatalogQuery(null)).toBe("");
  });

  it("static fallback uses starter vocab with unknown counts (not zeros)", () => {
    const fallback = buildStaticBoundedTagCatalogFallback();
    expect(fallback).toHaveLength(HOME_INTEREST_STATIC_TAG_VOCABULARY.length);
    expect(fallback.every((e) => e.useCount === null)).toBe(true);
    expect(fallback.map((e) => e.tag)).toEqual([
      ...HOME_INTEREST_STATIC_TAG_VOCABULARY,
    ]);
  });

  it("sorts by useCount DESC then tag ASC; nulls last", () => {
    const sorted = sortBoundedTagCatalogEntries([
      { tag: "zeta", useCount: 1 },
      { tag: "alpha", useCount: 5 },
      { tag: "beta", useCount: 5 },
      { tag: "unknown", useCount: null },
    ]);
    expect(sorted.map((e) => e.tag)).toEqual([
      "alpha",
      "beta",
      "zeta",
      "unknown",
    ]);
  });

  it("detects when cached popular can satisfy a typed query", () => {
    const popular = [
      { tag: "coffee", useCount: 3 },
      { tag: "food", useCount: 1 },
    ];
    expect(canSatisfyTagQueryFromCachedPopular(popular, "cof")).toBe(true);
    expect(canSatisfyTagQueryFromCachedPopular(popular, "yoga")).toBe(false);
    expect(canSatisfyTagQueryFromCachedPopular(popular, "")).toBe(false);
    expect(canSatisfyTagQueryFromCachedPopular(null, "cof")).toBe(false);
  });
});
