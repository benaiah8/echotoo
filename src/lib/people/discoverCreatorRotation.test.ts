import { describe, expect, it } from "vitest";
import { groupDiscoverOpportunities } from "./groupDiscoverOpportunities";

type Row = {
  id: string;
  creator_id: string;
  created_at: string;
  interested: 0 | 1;
};

type Ranked = Row & { creator_rn: number };

type Cursor = { v: number; b: 0 | 1; r: number; t: string; i: string };

function compareNewest(a: Row, b: Row): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/** Mirrors list_discover_pair_up_candidates creator_rn ordering. */
export function rankDiscoverCreators(rows: readonly Row[]): Ranked[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = `${row.interested}:${row.creator_id}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const ranked: Ranked[] = [];
  for (const list of groups.values()) {
    list.sort(compareNewest);
    list.forEach((row, index) => ranked.push({ ...row, creator_rn: index + 1 }));
  }
  ranked.sort((a, b) => {
    if (a.interested !== b.interested) return b.interested - a.interested;
    if (a.creator_rn !== b.creator_rn) return a.creator_rn - b.creator_rn;
    return compareNewest(a, b);
  });
  return ranked;
}

function afterCursor(row: Ranked, cursor: Cursor): boolean {
  if (row.interested < cursor.b) return true;
  if (row.interested !== cursor.b) return false;
  if (row.creator_rn > cursor.r) return true;
  if (row.creator_rn < cursor.r) return false;
  if (row.created_at < cursor.t) return true;
  if (row.created_at === cursor.t && row.id < cursor.i) return true;
  return false;
}

function page(rows: readonly Row[], limit: number, cursor: Cursor | null) {
  if (cursor && cursor.v !== 2) return { ids: [] as string[], hasMore: false };
  const ranked = rankDiscoverCreators(rows);
  const visible = cursor ? ranked.filter((row) => afterCursor(row, cursor)) : ranked;
  const hasMore = visible.length > limit;
  const slice = visible.slice(0, limit);
  const last = slice[slice.length - 1];
  const next: Cursor | null =
    hasMore && last
      ? {
          v: 2,
          b: last.interested,
          r: last.creator_rn,
          t: last.created_at,
          i: last.id,
        }
      : null;
  return { ids: slice.map((row) => row.id), creators: slice.map((row) => row.creator_id), next };
}

describe("Discover creator rotation", () => {
  it("spreads two creators and still returns every opportunity newest-first per creator", () => {
    const rows: Row[] = [
      { id: "a3", creator_id: "ada", created_at: "2026-11-03", interested: 0 },
      { id: "a2", creator_id: "ada", created_at: "2026-11-02", interested: 0 },
      { id: "a1", creator_id: "ada", created_at: "2026-11-01", interested: 0 },
      { id: "b2", creator_id: "ben", created_at: "2026-11-02", interested: 0 },
      { id: "b1", creator_id: "ben", created_at: "2026-11-01", interested: 0 },
    ];
    const ranked = rankDiscoverCreators(rows);
    expect(ranked.map((row) => row.id)).toEqual(["a3", "b2", "a2", "b1", "a1"]);
    expect(ranked.map((row) => row.creator_rn)).toEqual([1, 1, 2, 2, 3]);
  });

  it("keeps inbound interest ahead of the uninterested bucket", () => {
    const rows: Row[] = [
      { id: "old", creator_id: "ada", created_at: "2026-11-01", interested: 1 },
      { id: "new", creator_id: "ben", created_at: "2026-11-09", interested: 0 },
    ];
    expect(rankDiscoverCreators(rows).map((row) => row.id)).toEqual(["old", "new"]);
  });

  it("pages without duplicates or skips and rejects a pre-v2 cursor", () => {
    const rows: Row[] = [
      { id: "a3", creator_id: "ada", created_at: "2026-11-09", interested: 0 },
      { id: "a2", creator_id: "ada", created_at: "2026-11-08", interested: 0 },
      { id: "a1", creator_id: "ada", created_at: "2026-11-07", interested: 0 },
      { id: "b2", creator_id: "ben", created_at: "2026-11-06", interested: 0 },
      { id: "b1", creator_id: "ben", created_at: "2026-11-05", interested: 0 },
      { id: "c1", creator_id: "cara", created_at: "2026-11-04", interested: 0 },
    ];
    const first = page(rows, 4, null);
    const second = page(rows, 4, first.next ?? null);
    expect(first.ids).toEqual(["a3", "b2", "c1", "a2"]);
    expect(second.ids).toEqual(["b1", "a1"]);
    expect([...first.ids, ...second.ids]).toEqual(rankDiscoverCreators(rows).map((row) => row.id));
    expect(page(rows, 4, { v: 1, b: 0, r: 1, t: "2026-11-09", i: "a3" }).ids).toEqual([]);
  });

  it("one creator still yields every opportunity", () => {
    const rows: Row[] = [1, 2, 3, 4].map((n) => ({
      id: `a${n}`,
      creator_id: "ada",
      created_at: `2026-11-0${n}`,
      interested: 0 as const,
    }));
    expect(rankDiscoverCreators(rows).map((row) => row.id)).toEqual(["a4", "a3", "a2", "a1"]);
  });

  it("rotated order stays spread after consecutive card grouping", () => {
    const ranked = rankDiscoverCreators([
      { id: "a2", creator_id: "ada", created_at: "2026-11-03", interested: 0 },
      { id: "a1", creator_id: "ada", created_at: "2026-11-01", interested: 0 },
      { id: "b1", creator_id: "ben", created_at: "2026-11-02", interested: 0 },
    ]);
    const cards = groupDiscoverOpportunities(
      ranked.map((row) => ({ opportunity_id: row.id, creator_id: row.creator_id }))
    );
    expect(cards.map((card) => card.opportunities.map((row) => row.opportunity_id))).toEqual([
      ["a2"],
      ["b1"],
      ["a1"],
    ]);
  });
});
