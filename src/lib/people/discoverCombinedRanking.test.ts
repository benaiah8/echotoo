/**
 * Phase 3H–3M Combined Discover ranking fixtures + migration source contracts.
 * Local only — does not execute SQL against a database.
 *
 * Coverage note: Combined cursor matches Discover v4 plaintext keyset contract
 * (no Vault/pgcrypto). Ranking fixtures + migration source contracts.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COMBINED_CURSOR_KEYSET_KEYS,
  COMBINED_PRESENTATION_CONTRACT,
  type CombinedRankRow,
  combinedCreatorRn,
  compareSealedBoundary,
  kindOrd,
  pageCombinedRank,
  pageCombinedRankSealed,
  sortCombinedRank,
} from "./discoverCombinedRanking";

const migrationPath = resolve(
  process.cwd(),
  "supabase/migrations/20270109120000_list_combined_discover_candidates.sql"
);
const sql = readFileSync(migrationPath, "utf8")
  .replace(/^\uFEFF/, "")
  .replace(/\r\n/g, "\n");

function row(
  partial: Omit<CombinedRankRow, "kindOrd"> & { kind: CombinedRankRow["kind"] }
): CombinedRankRow {
  return { ...partial, kindOrd: kindOrd(partial.kind) };
}

const pool: CombinedRankRow[] = [
  row({
    id: "plan-unseen-inbound",
    creatorId: "c-hot",
    kind: "plan",
    sv: 0,
    interested: 1,
    rel: 2,
    tg: 0,
    ft: 0,
    createdAt: "2026-11-10T00:00:00.000Z",
  }),
  row({
    id: "event-unseen-stranger",
    creatorId: "c-new",
    kind: "event",
    sv: 0,
    interested: 0,
    rel: 0,
    tg: 0,
    ft: 0,
    createdAt: "2026-11-01T00:00:00.000Z",
  }),
  row({
    id: "event-seen-inbound",
    creatorId: "c-in",
    kind: "event",
    sv: 1,
    interested: 1,
    rel: 0,
    tg: 0,
    ft: 1,
    createdAt: "2026-11-20T00:00:00.000Z",
  }),
  row({
    id: "plan-unseen-tag",
    creatorId: "c-tag",
    kind: "plan",
    sv: 0,
    interested: 0,
    rel: 0,
    tg: 1,
    ft: 0,
    createdAt: "2026-11-02T00:00:00.000Z",
  }),
  row({
    id: "event-unseen-same-creator-newer",
    creatorId: "c-hot",
    kind: "event",
    sv: 0,
    interested: 1,
    rel: 1,
    tg: 0,
    ft: 0,
    createdAt: "2026-11-12T00:00:00.000Z",
  }),
  row({
    id: "plan-seen",
    creatorId: "c-plan",
    kind: "plan",
    sv: 1,
    interested: 0,
    rel: 0,
    tg: 0,
    ft: 0,
    createdAt: "2026-11-05T00:00:00.000Z",
  }),
];

describe("Combined Discover ranking fixtures", () => {
  const ranked = sortCombinedRank(pool);

  it("1. zero Plans → Events-only order still unseen-first", () => {
    const eventsOnly = sortCombinedRank(
      pool.filter((item) => item.kind === "event")
    );
    expect(eventsOnly.map((item) => item.id)).toEqual([
      "event-unseen-same-creator-newer",
      "event-unseen-stranger",
      "event-seen-inbound",
    ]);
  });

  it("2. one Plan can rank above Events (not section-trailing)", () => {
    const planIdx = ranked.findIndex((item) => item.id === "plan-unseen-inbound");
    const seenEvent = ranked.findIndex((item) => item.id === "event-seen-inbound");
    expect(planIdx).toBeLessThan(seenEvent);
  });

  it("3. multiple Plans interleave by hierarchy, not a Plans block", () => {
    expect(ranked.map((item) => item.kind).join(",")).not.toMatch(
      /^event(,event)*,plan(,plan)*$/
    );
  });

  it("4. cross-kind creator diversity shares creator_rn partition", () => {
    expect(
      ranked.filter((item) => item.creatorId === "c-hot").map((item) => item.id)
    ).toEqual(["event-unseen-same-creator-newer", "plan-unseen-inbound"]);
  });

  it("5. pages across kind boundaries without gaps or repeats", () => {
    const flat = pageCombinedRank(pool, 2).flat();
    expect(new Set(flat).size).toBe(flat.length);
    expect(flat).toEqual(ranked.map((item) => item.id));
  });

  it("6. frozen sv snapshot identity for pagination", () => {
    const before = pageCombinedRank(pool, 2).flat();
    const marked = pool.map((item) =>
      item.id === "event-unseen-stranger" ? { ...item, sv: 0 as const } : item
    );
    expect(pageCombinedRank(marked, 2).flat()).toEqual(before);
  });

  it("7. live interest flip can change unscrolled order (residual)", () => {
    const flipped = pool.map((item) =>
      item.id === "plan-unseen-tag"
        ? { ...item, interested: 1 as const, rel: 2 as const }
        : item
    );
    expect(sortCombinedRank(flipped)[0]?.id).toBe("plan-unseen-tag");
  });

  it("8. window/ft flip provides refresh variety without new weights", () => {
    const a = row({
      id: "tie-a",
      creatorId: "c-a",
      kind: "event",
      sv: 0,
      interested: 0,
      rel: 0,
      tg: 0,
      ft: 1,
      createdAt: "2026-11-03T00:00:00.000Z",
    });
    const b = row({
      id: "tie-b",
      creatorId: "c-b",
      kind: "plan",
      sv: 0,
      interested: 0,
      rel: 0,
      tg: 0,
      ft: 0,
      createdAt: "2026-11-04T00:00:00.000Z",
    });
    expect(sortCombinedRank([a, b]).map((item) => item.id)).toEqual([
      "tie-a",
      "tie-b",
    ]);
    expect(
      sortCombinedRank([
        { ...a, ft: 0 },
        { ...b, ft: 1 },
      ]).map((item) => item.id)
    ).toEqual(["tie-b", "tie-a"]);
  });

  it("9. presentation / refresh / dedupe contract", () => {
    expect(COMBINED_PRESENTATION_CONTRACT.explicitRefreshAdvanceWindow).toBe(
      true
    );
    expect(COMBINED_PRESENTATION_CONTRACT.clientDedupeByOpportunityId).toBe(
      true
    );
    expect(COMBINED_PRESENTATION_CONTRACT.plansEnterPersonKeyRotation).toBe(
      false
    );
  });
});

describe("Phase 3I/3K sealed cursor pagination fixtures", () => {
  it("10. continues when sealed cursor target ids are removed", () => {
    const pages = pageCombinedRankSealed(pool, 2, {
      dropIdsAfterPage: new Set([
        "event-unseen-same-creator-newer",
        "plan-unseen-inbound",
      ]),
    });
    expect(pages[0]?.length).toBe(2);
    expect(pages[1]?.length).toBeGreaterThan(0);
    expect(new Set(pages.flat()).size).toBe(pages.flat().length);
  });

  it("11. sealed boundary can skip same-creator sibling after target removal", () => {
    const ranks = combinedCreatorRn(pool);
    const first = sortCombinedRank(pool)[0]!;
    const sealed = { ...first, creatorRn: ranks.get(first.id) ?? 1 };
    const without = pool.filter((item) => item.id !== first.id);
    const after = sortCombinedRank(without).filter(
      (item) =>
        compareSealedBoundary(sealed, item, combinedCreatorRn(without)) < 0
    );
    expect(after.map((item) => item.id)).not.toContain("plan-unseen-inbound");
    expect(after.length).toBeGreaterThan(0);
  });

  it("12. non-cursor rank flips can reorder remaining rows (documented)", () => {
    const ranks0 = combinedCreatorRn(pool);
    const page0 = sortCombinedRank(pool).slice(0, 2);
    const sealed = {
      ...page0[1]!,
      creatorRn: ranks0.get(page0[1]!.id) ?? 1,
    };
    const boosted = pool.map((item) =>
      item.id === "event-unseen-stranger"
        ? { ...item, interested: 1 as const, rel: 2 as const }
        : item
    );
    const rest = sortCombinedRank(boosted).filter(
      (item) =>
        compareSealedBoundary(sealed, item, combinedCreatorRn(boosted)) < 0
    );
    expect(rest.map((item) => item.id)).not.toEqual(
      sortCombinedRank(pool)
        .slice(2)
        .map((item) => item.id)
    );
  });
});

describe("Combined migration source contract (Discover v4 cursor)", () => {
  it("13. additive; no standalone RPC replace; isolated apply only", () => {
    expect(sql).toContain("list_combined_discover_candidates");
    expect(sql).not.toContain(
      "CREATE OR REPLACE FUNCTION public.list_discover_pair_up_candidates"
    );
    expect(sql).not.toContain(
      "CREATE OR REPLACE FUNCTION public.list_open_plan_candidates"
    );
    expect(sql).not.toMatch(/(?:^|\n)\s*CREATE\s+EXTENSION\b/i);
    expect(sql).toContain("Apply this file in isolation only");
    expect(sql).toContain("never supabase db push");
  });

  it("14. reuses Discover v4 plaintext keyset; no Vault/pgcrypto cursor crypto", () => {
    expect(sql).toContain("'v', 4");
    expect(sql).toContain("v_cursor_v IS DISTINCT FROM 4");
    expect(sql).toContain("'k', v_last ->> 'candidate_kind'");
    expect(sql).toContain("'ko', (v_last ->> 'kind_ord')::integer");
    expect(sql).not.toContain("pgp_sym_encrypt");
    expect(sql).not.toContain("pgp_sym_decrypt");
    expect(sql).not.toContain("vault.decrypted_secrets");
    expect(sql).not.toContain("combined_cursor_secret");
    expect(sql).not.toContain("current_setting('app.combined_cursor_secret'");
    expect(sql).not.toContain("'box'");
    expect(sql).not.toContain("config_missing_secret");
    expect(sql).not.toContain("config_missing_pgcrypto");
    expect(sql).not.toContain("combined-box-v3");
  });

  it("15. response keeps error null; no secret config gate", () => {
    expect(sql).toContain("'error', NULL");
    expect(sql).not.toContain("'error', 'config_missing");
  });

  it("16. cursor mint includes Discover keyset fields plus kind", () => {
    const buildAt = sql.indexOf(
      "jsonb_strip_nulls(jsonb_build_object(\n                  'v', 4"
    );
    expect(buildAt).toBeGreaterThan(-1);
    const build = sql.slice(buildAt, sql.indexOf("))::text", buildAt));
    for (const key of COMBINED_CURSOR_KEYSET_KEYS) {
      if (key === "ko") continue;
      expect(build).toContain(`'${key}'`);
    }
    expect(build).toContain("'k'");
    expect(build).toContain("'ko'");
    expect(build).toContain("'u'");
    expect(build).toContain("'w'");
    expect(build).not.toContain("'box'");
    expect(build).not.toContain("'mac'");
    expect(build).not.toContain("'exp'");
  });

  it("17. viewer binding, hierarchy, auth, refresh", () => {
    expect(sql).toContain("v_viewer_fp := left(md5(v_me::text), 8)");
    expect(sql).toContain("(v_cursor_json ->> 'u') IS DISTINCT FROM v_viewer_fp");
    expect(sql).toContain("r.sv > v_cursor_sv");
    expect(sql).toContain("PARTITION BY e.sv, e.interested, e.creator_id");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path TO public, pg_temp");
    expect(sql).toContain("TO authenticated");
    expect(sql).toContain("advance p_window");
  });
});
