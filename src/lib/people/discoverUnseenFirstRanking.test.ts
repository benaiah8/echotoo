/**
 * Discover v3 unseen-first keyset. This mirrors the v4 cursor in
 * 20270106120000_discover_v3_unseen_first.sql. It does not execute SQL.
 * Seen state is frozen at page 0 (`asOf`); later marks do not move rows.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { peopleDiscoverV3EnabledFor } from "../featureFlags";

type Row = {
  id: string;
  creatorId: string;
  sv: 0 | 1;
  interested: 0 | 1;
  rel: 0 | 1 | 2;
  tg: -1 | 0 | 1;
  ft: 0 | 1;
  createdAt: string;
  seenAt?: string | null;
};

const AS_OF = "2026-11-28T00:00:00.000Z";

function seenAtPage(row: Row, asOf: string): 0 | 1 {
  if (!row.seenAt) return 0;
  const seen = Date.parse(row.seenAt);
  const start = Date.parse(asOf);
  const oldest = start - 14 * 24 * 60 * 60 * 1000;
  return seen <= start && seen >= oldest ? 1 : 0;
}

function withSnapshot(rows: Row[], asOf: string): Row[] {
  return rows.map((row) => ({ ...row, sv: seenAtPage(row, asOf) }));
}

function creatorRn(rows: Row[]): Map<string, number> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = `${row.sv}:${row.interested}:${row.creatorId}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const ranks = new Map<string, number>();
  for (const group of groups.values()) {
    const ordered = [...group].sort((a, b) =>
      a.createdAt === b.createdAt
        ? a.id < b.id
          ? 1
          : -1
        : a.createdAt < b.createdAt
          ? 1
          : -1
    );
    ordered.forEach((row, index) => ranks.set(row.id, index + 1));
  }
  return ranks;
}

function compare(a: Row, b: Row, ranks: Map<string, number>): number {
  const keys = [
    a.sv - b.sv,
    b.interested - a.interested,
    (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0),
    b.rel - a.rel,
    b.tg - a.tg,
    b.ft - a.ft,
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
    a.id < b.id ? 1 : a.id > b.id ? -1 : 0,
  ];
  return keys.find((key) => key !== 0) ?? 0;
}

function sortRows(rows: Row[]): Row[] {
  const ranks = creatorRn(rows);
  return [...rows].sort((a, b) => compare(a, b, ranks));
}

function afterCursor(sorted: Row[], cursor: Row, ranks: Map<string, number>): Row[] {
  return sorted.filter((row) => compare(cursor, row, ranks) < 0);
}

function pages(rows: Row[], limit: number): string[][] {
  const sorted = sortRows(rows);
  const ranks = creatorRn(rows);
  const out: string[][] = [];
  let cursor: Row | null = null;
  const seen = new Set<string>();
  for (let guard = 0; guard < rows.length + 2; guard += 1) {
    const rest: Row[] = cursor ? afterCursor(sorted, cursor, ranks) : sorted;
    if (rest.length === 0) break;
    const page: Row[] = rest.slice(0, limit);
    out.push(page.map((row) => row.id));
    for (const row of page) {
      if (seen.has(row.id)) throw new Error(`repeated ${row.id}`);
      seen.add(row.id);
    }
    cursor = page[page.length - 1] ?? null;
    if (page.length < limit) break;
  }
  return out;
}

const pool: Row[] = [
  {
    id: "seen-inbound",
    creatorId: "c-in",
    sv: 0,
    interested: 1,
    rel: 0,
    tg: 0,
    ft: 1,
    createdAt: "2026-11-20T00:00:00.000Z",
    seenAt: "2026-11-27T00:00:00.000Z",
  },
  {
    id: "unseen-stranger",
    creatorId: "c-new",
    sv: 0,
    interested: 0,
    rel: 0,
    tg: 0,
    ft: 0,
    createdAt: "2026-11-01T00:00:00.000Z",
    seenAt: null,
  },
  {
    id: "unseen-inbound",
    creatorId: "c-hot",
    sv: 0,
    interested: 1,
    rel: 2,
    tg: 1,
    ft: 0,
    createdAt: "2026-11-10T00:00:00.000Z",
    seenAt: null,
  },
  {
    id: "unseen-tag",
    creatorId: "c-tag",
    sv: 0,
    interested: 0,
    rel: 0,
    tg: 1,
    ft: 0,
    createdAt: "2026-11-02T00:00:00.000Z",
    seenAt: null,
  },
  {
    id: "tie-a",
    creatorId: "c-a",
    sv: 0,
    interested: 0,
    rel: 0,
    tg: 0,
    ft: 1,
    createdAt: "2026-11-03T00:00:00.000Z",
    seenAt: "2026-11-26T00:00:00.000Z",
  },
  {
    id: "tie-b",
    creatorId: "c-b",
    sv: 0,
    interested: 0,
    rel: 0,
    tg: 0,
    ft: 0,
    createdAt: "2026-11-04T00:00:00.000Z",
    seenAt: "2026-11-25T00:00:00.000Z",
  },
];

describe("discover v4 unseen-first keyset", () => {
  const ranked = sortRows(withSnapshot(pool, AS_OF));

  it("places every unseen row before every seen row", () => {
    const firstSeen = ranked.findIndex((row) => row.sv === 1);
    expect(ranked.slice(0, firstSeen).every((row) => row.sv === 0)).toBe(true);
    expect(ranked.slice(firstSeen).every((row) => row.sv === 1)).toBe(true);
    expect(ranked[0]?.id).toBe("unseen-inbound");
  });

  it("ranks a seen inbound card behind an unseen stranger", () => {
    const stranger = ranked.findIndex((row) => row.id === "unseen-stranger");
    const inbound = ranked.findIndex((row) => row.id === "seen-inbound");
    expect(stranger).toBeGreaterThanOrEqual(0);
    expect(inbound).toBeGreaterThan(stranger);
  });

  it("keeps interest ahead of tags inside the unseen group", () => {
    const unseen = ranked.filter((row) => row.sv === 0).map((row) => row.id);
    expect(unseen.indexOf("unseen-inbound")).toBeLessThan(
      unseen.indexOf("unseen-tag")
    );
  });

  it("still returns seen rows when nothing unseen remains", () => {
    const seenOnly = sortRows(
      withSnapshot(
        pool.filter((row) => row.seenAt),
        AS_OF
      )
    );
    expect(seenOnly.map((row) => row.id)).toEqual([
      "seen-inbound",
      "tie-a",
      "tie-b",
    ]);
  });

  it("uses the window bit only to break an otherwise equal seen tie", () => {
    const flipped = sortRows(
      withSnapshot(pool, AS_OF).map((row) =>
        row.id === "tie-a" || row.id === "tie-b"
          ? { ...row, ft: row.ft === 1 ? 0 : 1 }
          : row
      )
    );
    const before = ranked.filter((row) => row.sv === 1).map((row) => row.id);
    const after = flipped.filter((row) => row.sv === 1).map((row) => row.id);
    expect(before.slice(0, 1)).toEqual(["seen-inbound"]);
    expect(after.slice(0, 1)).toEqual(["seen-inbound"]);
    expect(before.slice(1)).toEqual(["tie-a", "tie-b"]);
    expect(after.slice(1)).toEqual(["tie-b", "tie-a"]);
  });

  it("pages across the unseen boundary without gaps or repeats", () => {
    const snap = withSnapshot(pool, AS_OF);
    const paged = pages(snap, 2);
    const flat = paged.flat();
    expect(new Set(flat).size).toBe(flat.length);
    expect(flat).toEqual(sortRows(snap).map((row) => row.id));
    expect(paged[0]?.every((id) => id.startsWith("unseen"))).toBe(true);
    expect(paged.some((page) => page.some((id) => id.startsWith("seen") || id.startsWith("tie")))).toBe(
      true
    );
  });

  it("ignores a seen mark that happens after the page-0 snapshot", () => {
    const snap = withSnapshot(pool, AS_OF);
    const before = pages(snap, 2).flat();
    const marked = snap.map((row) =>
      row.id === "unseen-stranger"
        ? { ...row, seenAt: "2026-11-28T01:00:00.000Z", sv: row.sv }
        : row
    );
    const frozen = marked.map((row) => ({
      ...row,
      sv: seenAtPage(
        { ...row, seenAt: row.id === "unseen-stranger" ? row.seenAt : row.seenAt },
        AS_OF
      ),
    }));
    expect(pages(frozen, 2).flat()).toEqual(before);
    const refreshed = withSnapshot(
      pool.map((row) =>
        row.id === "unseen-stranger"
          ? { ...row, seenAt: "2026-11-28T01:00:00.000Z" }
          : row
      ),
      "2026-11-28T02:00:00.000Z"
    );
    expect(sortRows(refreshed).find((row) => row.id === "unseen-stranger")?.sv).toBe(
      1
    );
  });
});

describe("discover unseen-first migration contract", () => {
  const sql = readFileSync(
    resolve(
      process.cwd(),
      "supabase/migrations/20270106120000_discover_v3_unseen_first.sql"
    ),
    "utf8"
  );
  const v3At = sql.indexOf("Cursor v=4");
  const v2 = sql.slice(sql.indexOf("IF p_window IS NULL THEN"), v3At);
  const v3 = sql.slice(v3At);

  it("keeps the v2 branch and isolates seen-state to v4", () => {
    expect(v2).toContain("v_cursor_v IS DISTINCT FROM 2");
    expect(v2).not.toContain("people_deck_seen");
    expect(v3).toContain("v_cursor_v IS DISTINCT FROM 4");
    expect(v3).toContain("people_deck_seen");
    expect(v3).toContain("seen_row.scope = 'discover'");
    expect(v3).toContain("interval '14 days'");
    expect(v3).not.toContain("LIMIT 1000");
    expect(v3).toContain("PARTITION BY e.sv, e.interested, e.creator_id");
    expect(v3).toContain("r.sv ASC");
    expect(v3).not.toContain("INSERT INTO public.people_deck_seen");
    expect(sql).not.toContain("list_pair_up_candidates");
    expect(sql).not.toContain("list_open_plan");
  });

  it("keeps production v3 off and marks seen from visibility", () => {
    expect(
      peopleDiscoverV3EnabledFor({
        dev: false,
        mode: "production",
        localOptIn: "1",
      })
    ).toBe(false);
    const list = readFileSync(
      resolve(process.cwd(), "src/components/people/PeopleFeedList.tsx"),
      "utf8"
    );
    expect(list).toContain("entry.intersectionRatio < 0.55");
    const overlay = readFileSync(
      resolve(process.cwd(), "src/pages/people/MatchDeckOverlay.tsx"),
      "utf8"
    );
    expect(overlay).toContain("orderDiscoverServerIds");
    expect(overlay).toContain("rebuildPairUpActiveOrderedIds");
  });
});
