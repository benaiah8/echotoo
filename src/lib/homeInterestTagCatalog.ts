/**
 * Bounded tag vocabulary for Home Filters / Preferences browsing.
 * Create Post remains the only place users create new tags.
 *
 * Extension point: swap `getHomeInterestTagCatalog` later for a bounded
 * server popular/search catalog — keep this shape stable.
 */

export type HomeInterestTagCatalogSource = "static_v1" | "server_bounded";

/** Chip model — `count` reserved for a future bounded catalog; unused now. */
export type HomeInterestTagChipModel = {
  tag: string;
  /** Optional real count from a future catalog. Do not fabricate. */
  count?: number | null;
};

export type HomeInterestTagCatalog = {
  source: HomeInterestTagCatalogSource;
  /** Normalized lowercase tokens (no leading #). */
  tags: readonly string[];
};

/**
 * Static vocabulary aligned with Create flow suggestions.
 * Not popularity-ranked; no DB scan.
 */
export const HOME_INTEREST_STATIC_TAG_VOCABULARY: readonly string[] = [
  "food",
  "drinks",
  "coffee",
  "date",
  "friends",
  "family",
  "outdoors",
  "nightlife",
  "museum",
  "games",
  "walk",
  "weekend",
  "summer",
  "music",
  "art",
  "sports",
  "fitness",
  "travel",
  "beach",
  "park",
  "market",
  "brunch",
  "dinner",
  "party",
] as const;

/**
 * Current catalog. Replace body later with a bounded RPC — do not call
 * getAvailableTags (full post scan) from Filters/Preferences.
 */
export function getHomeInterestTagCatalog(): HomeInterestTagCatalog {
  return {
    source: "static_v1",
    tags: HOME_INTEREST_STATIC_TAG_VOCABULARY,
  };
}

/** Build chip models (counts omitted until a real catalog provides them). */
export function toHomeInterestTagChipModels(
  tags: readonly string[],
  countByTag?: ReadonlyMap<string, number | null>
): HomeInterestTagChipModel[] {
  return tags.map((tag) => ({
    tag,
    count: countByTag?.has(tag) ? (countByTag.get(tag) ?? null) : null,
  }));
}

/** Chip models from bounded catalog entries (real or unknown counts). */
export function boundedEntriesToHomeInterestChipModels(
  entries: readonly { tag: string; useCount: number | null }[]
): HomeInterestTagChipModel[] {
  return entries.map((e) => ({ tag: e.tag, count: e.useCount }));
}

/** Local in-memory filter of the bounded catalog (no network). */
export function filterHomeInterestTagCatalog(
  tags: readonly string[],
  query: string
): string[] {
  const q = query.trim().toLowerCase().replace(/^#+/, "");
  if (!q) return [...tags];
  return tags.filter((tag) => tag.includes(q));
}

/**
 * Progressive local reveal inside bounded tag scrollers.
 * Batches grow via near-bottom threshold OR auto-fill when content
 * does not yet overflow (so users are never stuck on a non-scrollable box).
 */
export const HOME_TAG_BROWSER_INITIAL_VISIBLE = 18;
export const HOME_TAG_BROWSER_VISIBLE_STEP = 12;
export const HOME_TAG_BROWSER_NEAR_BOTTOM_PX = 48;

/** Compact chip metrics — match unselected Category `h-7` + `gap-1.5`. */
export const HOME_TAG_CHIP_H_PX = 28;
export const HOME_TAG_CHIP_GAP_PX = 6;
/** Vertical padding inside the scroll container (`p-1.5` × 2). */
export const HOME_TAG_LIST_PAD_Y_PX = 12;

export const HOME_CATEGORY_EXPANDED_VISIBLE_ROWS = 4;
export const HOME_PREFS_BROWSER_VISIBLE_ROWS = 5;
/** Selected Interested / Not Interested chip boxes — ~4 visible rows before scroll. */
export const HOME_PREFS_SELECTED_VISIBLE_ROWS = 4;

export function homeTagListMaxHeightPx(
  visibleRows: number,
  padYPx: number = HOME_TAG_LIST_PAD_Y_PX
): number {
  const rows = Math.max(1, visibleRows);
  return (
    rows * HOME_TAG_CHIP_H_PX +
    Math.max(0, rows - 1) * HOME_TAG_CHIP_GAP_PX +
    padYPx
  );
}

export const HOME_CATEGORY_EXPANDED_LIST_MAX_H = `${homeTagListMaxHeightPx(
  HOME_CATEGORY_EXPANDED_VISIBLE_ROWS
)}px`;

export const HOME_PREFS_BROWSER_LIST_MAX_H = `${homeTagListMaxHeightPx(
  HOME_PREFS_BROWSER_VISIBLE_ROWS
)}px`;

/** Max height for selected-preference chip wrap (no extra list pad). */
export const HOME_PREFS_SELECTED_LIST_MAX_H = `${homeTagListMaxHeightPx(
  HOME_PREFS_SELECTED_VISIBLE_ROWS,
  0
)}px`;

/** @deprecated Prefer HOME_TAG_BROWSER_* — kept as Category aliases. */
export const HOME_CATEGORY_INITIAL_VISIBLE = HOME_TAG_BROWSER_INITIAL_VISIBLE;
export const HOME_CATEGORY_VISIBLE_STEP = HOME_TAG_BROWSER_VISIBLE_STEP;

export function sliceHomeTagBrowser(
  tags: readonly string[],
  visibleCount: number
): { visible: string[]; hasMore: boolean; nextCount: number } {
  const safe = Math.max(0, visibleCount);
  const visible = tags.slice(0, safe);
  const hasMore = safe < tags.length;
  const nextCount = Math.min(
    tags.length,
    safe + HOME_TAG_BROWSER_VISIBLE_STEP
  );
  return { visible, hasMore, nextCount };
}

export const sliceHomeCategoryTags = sliceHomeTagBrowser;

/** Pure threshold check — only reveal when batch would change. */
export function shouldRevealNextTagBatch(opts: {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  hasMore: boolean;
  thresholdPx?: number;
}): boolean {
  if (!opts.hasMore) return false;
  const remaining = opts.scrollHeight - opts.scrollTop - opts.clientHeight;
  return remaining <= (opts.thresholdPx ?? HOME_TAG_BROWSER_NEAR_BOTTOM_PX);
}

/**
 * True when more catalog items exist but the scroller cannot scroll yet.
 * Progressive reveal must auto-advance in this case — users cannot scroll
 * a non-overflowing box to unlock the next batch.
 */
export function tagListNeedsFillToScroll(opts: {
  clientHeight: number;
  scrollHeight: number;
  hasMore: boolean;
}): boolean {
  if (!opts.hasMore) return false;
  if (opts.clientHeight <= 0) return false;
  return opts.scrollHeight <= opts.clientHeight + 1;
}
