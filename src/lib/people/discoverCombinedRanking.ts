/**
 * Combined Discover ranking contract (Phase 3H/3I / Architecture B).
 * Mirrors list_combined_discover_candidates keyset — local fixtures only.
 * Does not fetch, touch standalone Events/Plans RPCs, or implement FE merge.
 */

export type CombinedCandidateKind = "event" | "plan";

export type CombinedRankRow = {
  id: string;
  creatorId: string;
  kind: CombinedCandidateKind;
  /** 0 event, 1 plan — full-tie break only. */
  kindOrd: 0 | 1;
  sv: 0 | 1;
  interested: 0 | 1;
  rel: 0 | 1 | 2;
  tg: -1 | 0 | 1;
  ft: 0 | 1;
  createdAt: string;
};

export type CombinedSealedCursor = CombinedRankRow & {
  /** Sealed creator_rn from the page-boundary emit (cursor field `r`). */
  creatorRn: number;
};

/**
 * Discover v4-compatible keyset fields carried in the Combined cursor JSON
 * (plaintext base64url, same posture as list_discover_pair_up_candidates).
 * Combined also includes k (kind) alongside ko.
 */
export const COMBINED_CURSOR_KEYSET_KEYS = [
  "sv",
  "b",
  "r",
  "rel",
  "tg",
  "ft",
  "t",
  "ko",
] as const;

export function kindOrd(kind: CombinedCandidateKind): 0 | 1 {
  return kind === "event" ? 0 : 1;
}

/** Cross-kind creator diversity — same partition as SQL creator_rn. */
export function combinedCreatorRn(
  rows: readonly CombinedRankRow[]
): Map<string, number> {
  const groups = new Map<string, CombinedRankRow[]>();
  for (const row of rows) {
    const key = `${row.sv}:${row.interested}:${row.creatorId}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const ranks = new Map<string, number>();
  for (const group of groups.values()) {
    const ordered = [...group].sort((a, b) => {
      if (a.createdAt !== b.createdAt) {
        return a.createdAt < b.createdAt ? 1 : -1;
      }
      if (a.kindOrd !== b.kindOrd) return a.kindOrd - b.kindOrd;
      return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
    });
    ordered.forEach((row, index) => ranks.set(row.id, index + 1));
  }
  return ranks;
}

export function compareCombinedRank(
  a: CombinedRankRow,
  b: CombinedRankRow,
  ranks: Map<string, number>
): number {
  const keys = [
    a.sv - b.sv,
    b.interested - a.interested,
    (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0),
    b.rel - a.rel,
    b.tg - a.tg,
    b.ft - a.ft,
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
    a.kindOrd - b.kindOrd,
    a.id < b.id ? 1 : a.id > b.id ? -1 : 0,
  ];
  return keys.find((key) => key !== 0) ?? 0;
}

/**
 * SQL-accurate keyset using frozen page-boundary ranks (Discover v4 cursor).
 * Live creator_rn applies to candidate rows; sealed.creatorRn is frozen.
 */
export function compareSealedBoundary(
  sealed: CombinedSealedCursor,
  row: CombinedRankRow,
  liveRanks: Map<string, number>
): number {
  const rowRn = liveRanks.get(row.id) ?? 0;
  // Same key polarity as compareCombinedRank(cursor, row): cursor − row.
  const keys = [
    sealed.sv - row.sv,
    row.interested - sealed.interested,
    sealed.creatorRn - rowRn,
    row.rel - sealed.rel,
    row.tg - sealed.tg,
    row.ft - sealed.ft,
    sealed.createdAt < row.createdAt
      ? 1
      : sealed.createdAt > row.createdAt
        ? -1
        : 0,
    sealed.kindOrd - row.kindOrd,
    sealed.id < row.id ? 1 : sealed.id > row.id ? -1 : 0,
  ];
  return keys.find((key) => key !== 0) ?? 0;
}

export function sortCombinedRank(
  rows: readonly CombinedRankRow[]
): CombinedRankRow[] {
  const ranks = combinedCreatorRn(rows);
  return [...rows].sort((a, b) => compareCombinedRank(a, b, ranks));
}

export function afterCombinedCursor(
  sorted: readonly CombinedRankRow[],
  cursor: CombinedRankRow,
  ranks: Map<string, number>
): CombinedRankRow[] {
  return sorted.filter((row) => compareCombinedRank(cursor, row, ranks) < 0);
}

export function pageCombinedRank(
  rows: readonly CombinedRankRow[],
  limit: number
): string[][] {
  const ranks = combinedCreatorRn(rows);
  const sorted = sortCombinedRank(rows);
  const out: string[][] = [];
  let cursor: CombinedRankRow | null = null;
  const seen = new Set<string>();
  for (let guard = 0; guard < rows.length + 2; guard += 1) {
    const rest: CombinedRankRow[] = cursor
      ? afterCombinedCursor(sorted, cursor, ranks)
      : sorted;
    if (rest.length === 0) break;
    const page: CombinedRankRow[] = rest.slice(0, limit);
    out.push(page.map((row: CombinedRankRow) => row.id));
    for (const row of page) {
      if (seen.has(row.id)) throw new Error(`repeated ${row.id}`);
      seen.add(row.id);
    }
    cursor = page[page.length - 1] ?? null;
    if (page.length < limit) break;
  }
  return out;
}

/**
 * Page using sealed boundary ranks (Phase 3I). When a page-boundary id is
 * removed from the pool, continuation still uses the sealed tuple.
 */
export function pageCombinedRankSealed(
  rows: readonly CombinedRankRow[],
  limit: number,
  options?: { dropIdsAfterPage?: ReadonlySet<string> }
): string[][] {
  let pool = [...rows];
  const out: string[][] = [];
  let sealed: CombinedSealedCursor | null = null;
  const seen = new Set<string>();
  for (let guard = 0; guard < rows.length + 2; guard += 1) {
    const ranks = combinedCreatorRn(pool);
    const sorted = sortCombinedRank(pool);
    const rest: CombinedRankRow[] = sealed
      ? sorted.filter(
          (row: CombinedRankRow) =>
            compareSealedBoundary(sealed!, row, ranks) < 0
        )
      : sorted;
    if (rest.length === 0) break;
    const page: CombinedRankRow[] = rest.slice(0, limit);
    out.push(page.map((row: CombinedRankRow) => row.id));
    for (const row of page) {
      if (seen.has(row.id)) throw new Error(`repeated ${row.id}`);
      seen.add(row.id);
    }
    const last: CombinedRankRow = page[page.length - 1]!;
    sealed = { ...last, creatorRn: ranks.get(last.id) ?? 1 };
    if (options?.dropIdsAfterPage?.size) {
      pool = pool.filter((row) => !options.dropIdsAfterPage!.has(row.id));
    }
    if (page.length < limit) break;
  }
  return out;
}

export const COMBINED_PRESENTATION_CONTRACT = {
  preserveServerOrder: true,
  groupConsecutiveEventsOnly: true,
  planTilesBreakAppearanceRuns: true,
  /**
   * Explicit refresh: null cursor + new as_of (server) + advance p_window 0..7
   * (Discover ft diversity). Do not client-reorder across kinds.
   */
  explicitRefresh: "server-page0-only" as const,
  explicitRefreshAdvanceWindow: true,
  plansEnterPersonKeyRotation: false,
  /** Clients should dedupe by opportunity_id across pages (Discover-class residual). */
  clientDedupeByOpportunityId: true,
} as const;
