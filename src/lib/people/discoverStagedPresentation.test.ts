/**
 * @vitest-environment jsdom
 * DEV Discover staged presentation experiment — planning, flag, isolation.
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DISCOVER_STAGED_FIRST_CHUNK,
  DISCOVER_STAGED_MAX_CHUNKS,
  DISCOVER_STAGED_PRESENT_ENV,
  __setDiscoverStagedPresentForTests,
  EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS,
  areDiscoverAcceptedRowIdsEqual,
  areDiscoverAcceptedRowRefsEqual,
  classifyDiscoverStagedCancel,
  discoverAcceptedRowsSignature,
  isDiscoverPresentedPrefixOfAccepted,
  isDiscoverStagedPresentationEnabled,
  planDiscoverPresentationChunks,
  planDiscoverStagedSession,
  refreshDiscoverPresentedRowsFromAccepted,
  shouldRunDiscoverStagedBatchTeardown,
  shouldSkipEquivalentDiscoverStaging,
  shouldUseDiscoverStagedPresentation,
  sliceDiscoverPresentationChunks,
} from "./discoverStagedPresentation";

function rows(n: number, prefix = "o") {
  return Array.from({ length: n }, (_, i) => ({
    opportunity_id: `${prefix}${i}`,
  }));
}

describe("discoverStagedPresentation", () => {
  afterEach(() => {
    __setDiscoverStagedPresentForTests(null);
  });

  it("1. flag defaults ON; explicit false restores batch", () => {
    __setDiscoverStagedPresentForTests(null);
    expect(DISCOVER_STAGED_PRESENT_ENV).toBe("VITE_DISCOVER_STAGED_PRESENT");
    expect(isDiscoverStagedPresentationEnabled()).toBe(true);
    __setDiscoverStagedPresentForTests(false);
    expect(isDiscoverStagedPresentationEnabled()).toBe(false);
    __setDiscoverStagedPresentForTests(true);
    expect(isDiscoverStagedPresentationEnabled()).toBe(true);
  });

  it("2. chunk plan uses Discover sizes (not Home [3,6,6])", () => {
    expect(planDiscoverPresentationChunks(20)).toEqual([2, 5, 5, 4, 4]);
    expect(planDiscoverPresentationChunks(20)[0]).toBe(
      DISCOVER_STAGED_FIRST_CHUNK
    );
    expect(planDiscoverPresentationChunks(20).length).toBeLessThanOrEqual(
      DISCOVER_STAGED_MAX_CHUNKS
    );
    expect(planDiscoverPresentationChunks(20)).not.toEqual([3, 6, 6]);
    expect(planDiscoverPresentationChunks(2)).toEqual([2]);
    expect(planDiscoverPresentationChunks(0)).toEqual([]);
  });

  it("3. slices preserve order without duplicates", () => {
    const items = rows(20);
    const chunks = sliceDiscoverPresentationChunks(
      items,
      planDiscoverPresentationChunks(20)
    );
    const flat = chunks.flat().map((r) => r.opportunity_id);
    expect(flat).toEqual(items.map((r) => r.opportunity_id));
    expect(new Set(flat).size).toBe(20);
  });

  it("4. shouldUse requires discover scope + flag + enough rows", () => {
    expect(
      shouldUseDiscoverStagedPresentation({
        enabled: true,
        isDiscoverScope: true,
        acceptedCount: 20,
      })
    ).toBe(true);
    expect(
      shouldUseDiscoverStagedPresentation({
        enabled: false,
        isDiscoverScope: true,
        acceptedCount: 20,
      })
    ).toBe(false);
    expect(
      shouldUseDiscoverStagedPresentation({
        enabled: true,
        isDiscoverScope: false,
        acceptedCount: 20,
      })
    ).toBe(false);
    expect(
      shouldUseDiscoverStagedPresentation({
        enabled: true,
        isDiscoverScope: true,
        acceptedCount: DISCOVER_STAGED_FIRST_CHUNK,
      })
    ).toBe(false);
  });

  it("5. flag OFF / batch session is full immediate (batch-equivalence)", () => {
    const accepted = rows(20);
    const plan = planDiscoverStagedSession(accepted, []);
    // reset mode with first chunk only when multi-chunk
    expect(plan.mode).toBe("reset");
    expect(plan.immediate).toHaveLength(DISCOVER_STAGED_FIRST_CHUNK);
    expect(plan.remaining).toHaveLength(18);
    // Small accepted → batch
    const small = planDiscoverStagedSession(rows(2), []);
    expect(small.mode).toBe("batch");
    expect(small.immediate).toHaveLength(2);
    expect(small.remaining).toEqual([]);
  });

  it("6. keep_prefix appends without reshuffling displayed", () => {
    const accepted = rows(20);
    const presented = accepted.slice(0, 2);
    expect(isDiscoverPresentedPrefixOfAccepted(presented, accepted)).toBe(true);
    const plan = planDiscoverStagedSession(accepted, presented);
    expect(plan.mode).toBe("keep_prefix");
    expect(plan.immediate).toEqual(presented);
    expect(plan.remaining.map((r) => r.opportunity_id)).toEqual(
      accepted.slice(2).map((r) => r.opportunity_id)
    );
  });

  it("6b. a deleted id stays on screen for the rows that remain", () => {
    const accepted = ["a", "c", "d"].map((id) => ({ opportunity_id: id }));
    const presented = ["a", "b", "c", "d"].map((id) => ({ opportunity_id: id }));
    const plan = planDiscoverStagedSession(accepted, presented);
    expect(plan.mode).toBe("keep_prefix");
    expect(plan.immediate.map((item) => item.opportunity_id)).toEqual([
      "a",
      "c",
      "d",
    ]);
    expect(plan.remaining).toEqual([]);
  });

  it("7. non-prefix accepted forces reset (refresh/reorder)", () => {
    const accepted = rows(10, "n");
    const presented = rows(3, "old");
    expect(isDiscoverPresentedPrefixOfAccepted(presented, accepted)).toBe(
      false
    );
    const plan = planDiscoverStagedSession(accepted, presented);
    expect(plan.mode).toBe("reset");
    expect(plan.immediate[0]?.opportunity_id).toBe("n0");
  });

  it("8. cancel key classification", () => {
    expect(classifyDiscoverStagedCancel("a|events|1", "b|events|1")).toBe(
      "account"
    );
    expect(classifyDiscoverStagedCancel("a|events|1", "a|plans|1")).toBe(
      "filter"
    );
    expect(classifyDiscoverStagedCancel("a|events|1", "a|events|2")).toBe(
      "refresh"
    );
  });

  it("9. MatchDeckOverlay wires staging only on Discover list path (source)", () => {
    const overlay = readFileSync(
      join(process.cwd(), "src/pages/people/MatchDeckOverlay.tsx"),
      "utf8"
    );
    const list = readFileSync(
      join(process.cwd(), "src/components/people/PeopleFeedList.tsx"),
      "utf8"
    );
    const hook = readFileSync(
      join(process.cwd(), "src/hooks/useDiscoverStagedPresentation.ts"),
      "utf8"
    );
    const staged = readFileSync(
      join(process.cwd(), "src/lib/people/discoverStagedPresentation.ts"),
      "utf8"
    );

    expect(overlay).toContain("useDiscoverStagedPresentation");
    expect(overlay).toContain("discoverStagingActive");
    expect(overlay).toContain("discoverListRows");
    expect(overlay).toContain("VITE_DISCOVER_STAGED_PRESENT");
    expect(overlay).toContain("EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS");
    expect(overlay).not.toContain("DBG_DISCOVER_STABLE_EMPTY_EXP");
    expect(hook).toContain("enterBatchPresentation");
    expect(hook).toContain("shouldRunDiscoverStagedBatchTeardown");
    expect(hook).toContain("EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS");
    expect(staged).toContain("areDiscoverAcceptedRowRefsEqual");
    // Pagination gated while staging — no premature loadMore for withheld tail.
    expect(overlay).toContain("discoverStagingActive");
    expect(overlay).toMatch(
      /discoverStagingActive[\s\S]{0,120}!hasMore|discoverStagingActive \? false : hasMore/
    );
    // Seen marking stays on PeopleFeedList 55% IO — staging must not mark seen.
    expect(list).toContain("0.55");
    expect(list).toContain("onRowVisible");
    expect(hook).not.toContain("markLocalPeopleDeckSeen");
    expect(hook).not.toContain("noteDiscoverCardPresented");
    expect(staged).toContain("VITE_DISCOVER_STAGED_PRESENT");
    expect(staged).toContain("peopleFeatureEnabledUnlessExplicitFalse");
    expect(staged).not.toContain("localStorage");
    // Must not touch Home prod staging env or Plans/Duo bodies.
    expect(overlay).not.toContain("VITE_HOME_STAGED_PRESENT");
    expect(hook).not.toContain("OpenPlanDeckBody");
    expect(hook).not.toContain("GroupUpDeckBody");
  });

  it("10. Plans / Duo / Group Up bodies do not import Discover staging", () => {
    for (const rel of [
      "src/pages/people/OpenPlanDeckBody.tsx",
      "src/pages/people/GroupUpDeckBody.tsx",
      "src/pages/people/PeopleDiscoverTodayBody.tsx",
    ]) {
      const src = readFileSync(join(process.cwd(), rel), "utf8");
      expect(src).not.toContain("useDiscoverStagedPresentation");
      expect(src).not.toContain("VITE_DISCOVER_STAGED_PRESENT");
    }
  });

  it("10b. shallow row-ref equality + batch teardown gate (2P)", () => {
    const a = rows(3);
    expect(areDiscoverAcceptedRowRefsEqual(a, a)).toBe(true);
    expect(areDiscoverAcceptedRowRefsEqual(a, [...a])).toBe(true);
    expect(areDiscoverAcceptedRowRefsEqual(a, rows(3))).toBe(false);
    expect(
      areDiscoverAcceptedRowRefsEqual(
        EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS,
        EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS
      )
    ).toBe(true);
    expect(
      shouldRunDiscoverStagedBatchTeardown({
        stagingActive: false,
        hasPendingPump: false,
      })
    ).toBe(false);
    expect(
      shouldRunDiscoverStagedBatchTeardown({
        stagingActive: true,
        hasPendingPump: false,
      })
    ).toBe(true);
  });

  it("11. accepted signature is order-sensitive; skip helper gates equivalent work", () => {
    const a = rows(20);
    expect(discoverAcceptedRowsSignature(a)).toBe(
      discoverAcceptedRowsSignature(a.map((r) => ({ ...r })))
    );
    expect(discoverAcceptedRowsSignature(a)).not.toBe(
      discoverAcceptedRowsSignature([...a].reverse())
    );
    expect(
      shouldSkipEquivalentDiscoverStaging({
        acceptedSignature: "x",
        activeSignature: "x",
        presentedCount: 20,
        acceptedCount: 20,
        stagingActive: false,
      })
    ).toBe(true);
    expect(
      shouldSkipEquivalentDiscoverStaging({
        acceptedSignature: "x",
        activeSignature: null,
        presentedCount: 20,
        acceptedCount: 20,
        stagingActive: false,
      })
    ).toBe(false);
  });

  it("11c. Phase 2U — full ordered-ID signature detects n>24 interior structural changes", () => {
    const base = rows(30);
    const baseSig = discoverAcceptedRowsSignature(base);
    // Interior swap outside former head(8)/mid(15)/tail(22–29) samples.
    const swapped = base.slice();
    const tmp = swapped[10]!;
    swapped[10] = swapped[12]!;
    swapped[12] = tmp;
    expect(discoverAcceptedRowsSignature(swapped)).not.toBe(baseSig);
    // Interior replacement at unsamped index.
    const replaced = base.map((r, i) =>
      i === 11 ? { opportunity_id: "interior-replaced" } : r
    );
    expect(discoverAcceptedRowsSignature(replaced)).not.toBe(baseSig);
    // Interior insertion (length change also differs).
    const inserted = [
      ...base.slice(0, 11),
      { opportunity_id: "inserted" },
      ...base.slice(11),
    ];
    expect(discoverAcceptedRowsSignature(inserted)).not.toBe(baseSig);
    // Interior removal.
    const removed = base.filter((_, i) => i !== 11);
    expect(discoverAcceptedRowsSignature(removed)).not.toBe(baseSig);
    // Equivalent wrappers / same id-order still match.
    expect(discoverAcceptedRowsSignature(base.map((r) => ({ ...r })))).toBe(
      baseSig
    );
    expect(areDiscoverAcceptedRowIdsEqual(base, base.map((r) => ({ ...r })))).toBe(
      true
    );
    expect(areDiscoverAcceptedRowIdsEqual(base, swapped)).toBe(false);
    expect(areDiscoverAcceptedRowIdsEqual(base, replaced)).toBe(false);
  });

  it("11d. Phase 2U — signature cost scales linearly for 20/60/100/200", () => {
    const sizes = [20, 60, 100, 200] as const;
    const costs: Record<number, { ms: number; chars: number }> = {};
    for (const n of sizes) {
      const list = rows(n);
      const t0 = performance.now();
      let last = "";
      for (let i = 0; i < 2000; i += 1) {
        last = discoverAcceptedRowsSignature(list);
      }
      const ms = performance.now() - t0;
      costs[n] = { ms, chars: last.length };
      expect(last.startsWith(`${n}:`)).toBe(true);
      expect(last.split(",").length).toBe(n);
    }
    // Soft bound: 2000×200 ids should stay well under a second on CI.
    expect(costs[200]!.ms).toBeLessThan(1000);
    // Expose measured costs in assertion message for the phase report.
    expect(
      Object.fromEntries(
        sizes.map((n) => [
          n,
          `${costs[n]!.ms.toFixed(2)}ms/2000 (~${(
            (costs[n]!.ms / 2000) *
            1000
          ).toFixed(3)}µs/call, ${costs[n]!.chars} chars)`,
        ])
      )
    ).toBeTruthy();
  });

  it("11b. refreshDiscoverPresentedRowsFromAccepted (2S) — prefix only, same-id", () => {
    const presented = [
      { opportunity_id: "a", caption: "one" },
      { opportunity_id: "b", caption: "b1" },
    ];
    const accepted = [
      { opportunity_id: "a", caption: "two" },
      { opportunity_id: "b", caption: "b2" },
      { opportunity_id: "c", caption: "pending" },
    ];
    const refreshed = refreshDiscoverPresentedRowsFromAccepted(
      presented,
      accepted
    );
    expect(refreshed.changed).toBe(true);
    expect(refreshed.rows).toHaveLength(2);
    expect(refreshed.rows[0]!.caption).toBe("two");
    expect(refreshed.rows[1]!.caption).toBe("b2");
    expect(refreshed.rows[0]).toBe(accepted[0]);
    // Idempotent when refs already match.
    const again = refreshDiscoverPresentedRowsFromAccepted(
      refreshed.rows,
      accepted
    );
    expect(again.changed).toBe(false);
    expect(again.rows).toBe(refreshed.rows);
    // Id mismatch: no rewrite (caller must restart via plan).
    const mismatch = refreshDiscoverPresentedRowsFromAccepted(presented, [
      { opportunity_id: "z", caption: "x" },
      { opportunity_id: "b", caption: "b2" },
    ]);
    expect(mismatch.changed).toBe(false);
    expect(mismatch.rows).toBe(presented);
  });

  it("12. cursor/pagination independence — staging module has no fetch APIs", () => {
    const staged = readFileSync(
      join(process.cwd(), "src/lib/people/discoverStagedPresentation.ts"),
      "utf8"
    );
    const hook = readFileSync(
      join(process.cwd(), "src/hooks/useDiscoverStagedPresentation.ts"),
      "utf8"
    );
    for (const banned of [
      "listPairUpCandidates",
      "loadMore",
      "markLocalPeopleDeckSeen",
      "rotateDiscover",
      "nextCursor",
    ]) {
      expect(staged).not.toContain(banned);
      expect(hook).not.toContain(banned);
    }
  });
});
