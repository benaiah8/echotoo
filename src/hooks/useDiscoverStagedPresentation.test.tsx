/**
 * @vitest-environment jsdom
 * P5: generation-scoped cancel, no hidden-tab work, no duplicate equivalent sessions.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDiscoverStagedPresentation } from "./useDiscoverStagedPresentation";
import {
  EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS,
  __setDiscoverStagedPresentForTests,
  areDiscoverAcceptedRowRefsEqual,
  discoverAcceptedRowsSignature,
  shouldRunDiscoverStagedBatchTeardown,
  shouldSkipEquivalentDiscoverStaging,
} from "../lib/people/discoverStagedPresentation";
import {
  __resetDiscoverLoadPresentDebugForTests,
  __setDiscoverLoadPresentDebugFlagForTests,
  getDiscoverLoadPresentTimeline,
} from "../lib/people/discoverLoadPresentationDebug";

type Row = { opportunity_id: string };

function makeRows(n: number, prefix = "id"): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    opportunity_id: `${prefix}-${i}`,
  }));
}

function flushFrames(queue: FrameRequestCallback[], rounds = 8) {
  for (let r = 0; r < rounds; r += 1) {
    const batch = queue.splice(0, queue.length);
    if (batch.length === 0) break;
    for (const cb of batch) cb(r);
  }
}

type Snap = {
  presentedCount: number;
  stagingActive: boolean;
  ids: string[];
};

function Harness(props: {
  isDiscoverScope: boolean;
  acceptedRows: Row[];
  peopleTabVisible: boolean;
  cancelKey: string;
  onSnap: (s: Snap) => void;
}) {
  const r = useDiscoverStagedPresentation(props);
  props.onSnap({
    presentedCount: r.presentedCount,
    stagingActive: r.stagingActive,
    ids: r.presentedRows.map((row) => row.opportunity_id),
  });
  return null;
}

describe("useDiscoverStagedPresentation P5 lifecycle", () => {
  const rafQueue: FrameRequestCallback[] = [];
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let latest: Snap = { presentedCount: 0, stagingActive: false, ids: [] };

  beforeEach(() => {
    rafQueue.length = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    __resetDiscoverLoadPresentDebugForTests();
    __setDiscoverLoadPresentDebugFlagForTests(true);
    __setDiscoverStagedPresentForTests(true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    host?.remove();
    root = null;
    host = null;
    __setDiscoverStagedPresentForTests(null);
    __resetDiscoverLoadPresentDebugForTests();
    vi.restoreAllMocks();
  });

  function renderHarness(props: {
    isDiscoverScope?: boolean;
    acceptedRows: Row[];
    peopleTabVisible?: boolean;
    cancelKey?: string;
  }) {
    act(() => {
      root!.render(
        <Harness
          isDiscoverScope={props.isDiscoverScope ?? true}
          acceptedRows={props.acceptedRows}
          peopleTabVisible={props.peopleTabVisible ?? true}
          cancelKey={props.cancelKey ?? "u|events|0"}
          onSnap={(s) => {
            latest = s;
          }}
        />
      );
    });
  }

  function stagedTypes() {
    return getDiscoverLoadPresentTimeline()
      .filter((e) => String(e.type).startsWith("discover_staged"))
      .map((e) => e.type);
  }

  function chunksAfterLastTabHidden() {
    const tl = getDiscoverLoadPresentTimeline();
    let lastHide = -1;
    for (let i = 0; i < tl.length; i += 1) {
      if (
        tl[i]!.type === "discover_staged_cancelled" &&
        tl[i]!.detail?.reason === "tab_hidden"
      ) {
        lastHide = i;
      }
    }
    if (lastHide < 0) return [];
    return tl
      .slice(lastHide + 1)
      .filter((e) => e.type === "discover_staged_chunk_enqueued");
  }

  it("1. hide while chunks pending cancels and blocks further enqueues", () => {
    const accepted = makeRows(20);
    renderHarness({ acceptedRows: accepted });
    expect(latest.presentedCount).toBe(2);
    expect(rafQueue.length).toBeGreaterThan(0);

    const presentedAtHide = latest.presentedCount;
    renderHarness({ acceptedRows: accepted, peopleTabVisible: false });

    expect(latest.presentedCount).toBe(presentedAtHide);
    expect(latest.stagingActive).toBe(false);
    expect(stagedTypes()).toContain("discover_staged_cancelled");

    // Flush any stale frames that were already queued before hide.
    act(() => {
      flushFrames(rafQueue, 40);
    });

    expect(latest.presentedCount).toBe(presentedAtHide);
    expect(chunksAfterLastTabHidden()).toEqual([]);
  });

  it("2. scheduled callback after cancellation does not grow presented", () => {
    const accepted = makeRows(20);
    renderHarness({ acceptedRows: accepted });
    expect(latest.presentedCount).toBe(2);
    // Capture pending frames then hide before flushing.
    expect(rafQueue.length).toBeGreaterThan(0);
    renderHarness({ acceptedRows: accepted, peopleTabVisible: false });
    const before = latest.presentedCount;
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(before);
    expect(
      getDiscoverLoadPresentTimeline().filter(
        (e) => e.type === "discover_staged_chunk_enqueued"
      ).length
    ).toBeLessThanOrEqual(2); // first useful chunk only (possibly once)
  });

  it("3. leave and return resumes from valid prefix without blank/reorder", () => {
    const accepted = makeRows(20);
    renderHarness({ acceptedRows: accepted });
    expect(latest.ids).toEqual(["id-0", "id-1"]);

    renderHarness({ acceptedRows: accepted, peopleTabVisible: false });
    const frozen = [...latest.ids];

    renderHarness({ acceptedRows: accepted, peopleTabVisible: true });
    expect(latest.ids.slice(0, frozen.length)).toEqual(frozen);
    expect(latest.presentedCount).toBeGreaterThan(0);

    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
    expect(latest.ids).toEqual(accepted.map((r) => r.opportunity_id));
  });

  it("4. Strict Mode double-effect does not exceed accepted length", () => {
    const accepted = makeRows(20);
    // Simulate Strict: mount, unmount, remount with same props.
    renderHarness({ acceptedRows: accepted });
    act(() => {
      root!.unmount();
    });
    root = createRoot(host!);
    renderHarness({ acceptedRows: accepted });
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
    expect(new Set(latest.ids).size).toBe(20);
  });

  it("5. repeated equivalent accepted-row updates do not restart staging", () => {
    const accepted = makeRows(20);
    renderHarness({ acceptedRows: accepted });
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
    const sessionsBefore = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;

    // New array reference, same ids.
    renderHarness({ acceptedRows: accepted.map((r) => ({ ...r })) });
    act(() => {
      flushFrames(rafQueue, 10);
    });
    const sessionsAfter = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    expect(sessionsAfter).toBe(sessionsBefore);
    expect(latest.presentedCount).toBe(20);
  });

  it("5b. Phase 2U — n>24 interior swap restarts; wrappers/content do not", () => {
    const accepted = makeRows(30);
    renderHarness({ acceptedRows: accepted });
    act(() => flushFrames(rafQueue, 50));
    expect(latest.presentedCount).toBe(30);
    const sessionsAfterComplete = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;

    // Equivalent wrappers — no restart.
    renderHarness({ acceptedRows: accepted.map((r) => ({ ...r })) });
    act(() => flushFrames(rafQueue, 5));
    expect(
      getDiscoverLoadPresentTimeline().filter(
        (e) => e.type === "discover_staged_session_start"
      ).length
    ).toBe(sessionsAfterComplete);
    expect(latest.presentedCount).toBe(30);

    // Same-ID content-only — no restart (2S).
    renderHarness({
      acceptedRows: accepted.map((r, i) =>
        i === 0 ? { ...r, opportunity_id: r.opportunity_id } : { ...r }
      ),
    });
    act(() => flushFrames(rafQueue, 5));
    expect(
      getDiscoverLoadPresentTimeline().filter(
        (e) => e.type === "discover_staged_session_start"
      ).length
    ).toBe(sessionsAfterComplete);

    // Interior swap formerly invisible to sampled signature — must restart.
    const swapped = accepted.slice();
    const tmp = swapped[10]!;
    swapped[10] = swapped[12]!;
    swapped[12] = tmp;
    expect(discoverAcceptedRowsSignature(swapped)).not.toBe(
      discoverAcceptedRowsSignature(accepted)
    );
    renderHarness({ acceptedRows: swapped });
    expect(latest.ids.slice(0, 2)).toEqual([
      swapped[0]!.opportunity_id,
      swapped[1]!.opportunity_id,
    ]);
    act(() => flushFrames(rafQueue, 50));
    expect(latest.presentedCount).toBe(30);
    expect(latest.ids).toEqual(swapped.map((r) => r.opportunity_id));
    expect(
      getDiscoverLoadPresentTimeline().filter(
        (e) => e.type === "discover_staged_session_start"
      ).length
    ).toBeGreaterThan(sessionsAfterComplete);

    // Interior replacement similarly forces a new structural session.
    const sessionsBeforeReplace = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    const replaced = swapped.map((r, i) =>
      i === 11 ? { opportunity_id: "id-interior-new" } : r
    );
    renderHarness({ acceptedRows: replaced });
    act(() => flushFrames(rafQueue, 50));
    expect(latest.ids[11]).toBe("id-interior-new");
    expect(
      getDiscoverLoadPresentTimeline().filter(
        (e) => e.type === "discover_staged_session_start"
      ).length
    ).toBeGreaterThan(sessionsBeforeReplace);
  });

  it("6. genuine page append after completed stage extends without reshuffle", () => {
    const first = makeRows(20);
    renderHarness({ acceptedRows: first });
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);

    const more = first.concat(makeRows(8, "extra"));
    renderHarness({ acceptedRows: more });
    expect(latest.ids.slice(0, 20)).toEqual(
      first.map((r) => r.opportunity_id)
    );
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(28);
    expect(latest.ids[0]).toBe("id-0");
  });

  it("7. refresh/filter replacement clears stale prefix", () => {
    renderHarness({
      acceptedRows: makeRows(12),
      cancelKey: "u|events|0",
    });
    act(() => flushFrames(rafQueue, 10));

    const next = makeRows(12, "filt");
    renderHarness({
      acceptedRows: next,
      cancelKey: "u|plans|0",
    });
    act(() => flushFrames(rafQueue, 40));
    expect(latest.ids[0]).toBe("filt-0");
    expect(latest.ids.some((id) => id.startsWith("id-"))).toBe(false);
  });

  it("8. stable prefix ordering under staging", () => {
    const accepted = makeRows(20);
    renderHarness({ acceptedRows: accepted });
    const first = [...latest.ids];
    act(() => {
      flushFrames(rafQueue, 4);
    });
    expect(latest.ids.slice(0, first.length)).toEqual(first);
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.ids).toEqual(accepted.map((r) => r.opportunity_id));
  });

  it("9. flag OFF batch-equivalence and non-discover passthrough", () => {
    __setDiscoverStagedPresentForTests(false);
    const accepted = makeRows(20);
    renderHarness({ acceptedRows: accepted });
    expect(latest.presentedCount).toBe(20);
    expect(latest.stagingActive).toBe(false);

    __setDiscoverStagedPresentForTests(true);
    renderHarness({ isDiscoverScope: false, acceptedRows: accepted });
    expect(latest.presentedCount).toBe(20);
    expect(latest.stagingActive).toBe(false);
  });

  it("10. signature helpers skip equivalent work and stay order-sensitive", () => {
    const a = makeRows(5);
    const b = makeRows(5);
    expect(discoverAcceptedRowsSignature(a)).toBe(
      discoverAcceptedRowsSignature(b)
    );
    expect(discoverAcceptedRowsSignature(a)).not.toBe(
      discoverAcceptedRowsSignature([...a].reverse())
    );
    expect(
      shouldSkipEquivalentDiscoverStaging({
        acceptedSignature: "sig",
        activeSignature: "sig",
        presentedCount: 20,
        acceptedCount: 20,
        stagingActive: false,
      })
    ).toBe(true);
    expect(
      shouldSkipEquivalentDiscoverStaging({
        acceptedSignature: "sig",
        activeSignature: "sig",
        presentedCount: 4,
        acceptedCount: 20,
        stagingActive: true,
      })
    ).toBe(true);
    expect(
      shouldSkipEquivalentDiscoverStaging({
        acceptedSignature: "new",
        activeSignature: "sig",
        presentedCount: 20,
        acceptedCount: 20,
        stagingActive: false,
      })
    ).toBe(false);
  });
});

describe("useDiscoverStagedPresentation 2P update-loop fix", () => {
  const rafQueue: FrameRequestCallback[] = [];
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let renderCount = 0;
  let latest: Snap = { presentedCount: 0, stagingActive: false, ids: [] };
  let latestCaption: string | undefined;

  type RowEx = Row & { caption?: string; status?: string };

  function HarnessEx(props: {
    isDiscoverScope: boolean;
    acceptedRows: RowEx[];
    peopleTabVisible: boolean;
    cancelKey: string;
  }) {
    renderCount += 1;
    const r = useDiscoverStagedPresentation(props);
    latest = {
      presentedCount: r.presentedCount,
      stagingActive: r.stagingActive,
      ids: r.presentedRows.map((row) => row.opportunity_id),
    };
    latestCaption = (r.presentedRows[0] as RowEx | undefined)?.caption;
    return null;
  }

  beforeEach(() => {
    rafQueue.length = 0;
    renderCount = 0;
    latestCaption = undefined;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    __resetDiscoverLoadPresentDebugForTests();
    __setDiscoverLoadPresentDebugFlagForTests(false);
    __setDiscoverStagedPresentForTests(true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    host?.remove();
    root = null;
    host = null;
    __setDiscoverStagedPresentForTests(null);
    __resetDiscoverLoadPresentDebugForTests();
    vi.restoreAllMocks();
  });

  function paint(props: {
    isDiscoverScope?: boolean;
    acceptedRows: RowEx[];
    peopleTabVisible?: boolean;
    cancelKey?: string;
  }) {
    act(() => {
      root!.render(
        <HarnessEx
          isDiscoverScope={props.isDiscoverScope ?? true}
          acceptedRows={props.acceptedRows}
          peopleTabVisible={props.peopleTabVisible ?? true}
          cancelKey={props.cancelKey ?? "u|events|0"}
        />
      );
    });
  }

  it("pre-fix: always committing acceptedRows reproduces unbounded commits", () => {
    // Documents the A-phase failure mode: every fresh [] would setState.
    let commits = 0;
    const buggyCommit = (_rows: Row[]) => {
      commits += 1;
    };
    for (let i = 0; i < 50; i += 1) {
      buggyCommit([]);
    }
    expect(commits).toBe(50);
    // Idempotent teardown only when staging/pending — empty idle stays 0.
    let teardowns = 0;
    for (let i = 0; i < 50; i += 1) {
      if (
        shouldRunDiscoverStagedBatchTeardown({
          stagingActive: false,
          hasPendingPump: false,
        })
      ) {
        teardowns += 1;
      }
    }
    expect(teardowns).toBe(0);
  });

  it("fresh empty arrays off Discover stay bounded (flag ON)", () => {
    paint({ isDiscoverScope: true, acceptedRows: makeRows(3) });
    const afterDiscover = renderCount;
    for (let i = 0; i < 40; i += 1) {
      paint({ isDiscoverScope: false, acceptedRows: [] });
    }
    expect(latest.stagingActive).toBe(false);
    expect(latest.presentedCount).toBe(0);
    // One transition + parent paints — not an update-depth storm (~50+).
    expect(renderCount - afterDiscover).toBeLessThan(45);
  });

  it("stable empty module constant off Discover stays bounded", () => {
    paint({ isDiscoverScope: true, acceptedRows: makeRows(5) });
    const base = renderCount;
    for (let i = 0; i < 40; i += 1) {
      paint({
        isDiscoverScope: false,
        acceptedRows: EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS as RowEx[],
      });
    }
    expect(renderCount - base).toBeLessThan(45);
    expect(latest.presentedCount).toBe(0);
  });

  it("flag OFF + repeated equivalent nonempty arrays stay bounded", () => {
    __setDiscoverStagedPresentForTests(false);
    const row = { opportunity_id: "a", caption: "x" };
    paint({ acceptedRows: [row] });
    const base = renderCount;
    for (let i = 0; i < 40; i += 1) {
      paint({ acceptedRows: [row] });
    }
    expect(latest.presentedCount).toBe(1);
    expect(latest.ids).toEqual(["a"]);
    expect(renderCount - base).toBeLessThan(45);
  });

  it("same-ID content updates still surface in batch mode", () => {
    __setDiscoverStagedPresentForTests(false);
    const v1 = { opportunity_id: "a", caption: "one", status: "idle" };
    paint({ acceptedRows: [v1] });
    expect(latestCaption).toBe("one");
    const v2 = { opportunity_id: "a", caption: "two", status: "pending" };
    paint({ acceptedRows: [v2] });
    expect(latest.ids).toEqual(["a"]);
    expect(latestCaption).toBe("two");
    expect(areDiscoverAcceptedRowRefsEqual([v1], [v2])).toBe(false);
  });

  it("zero / one / multiple candidates batch passthrough", () => {
    __setDiscoverStagedPresentForTests(false);
    paint({ acceptedRows: [] });
    expect(latest.presentedCount).toBe(0);
    paint({ acceptedRows: makeRows(1) });
    expect(latest.presentedCount).toBe(1);
    paint({ acceptedRows: makeRows(3) });
    expect(latest.presentedCount).toBe(3);
    expect(latest.stagingActive).toBe(false);
  });

  it("scope transition Discover → Plans → Discover preserves staging contracts", () => {
    const accepted = makeRows(20);
    paint({ isDiscoverScope: true, acceptedRows: accepted });
    expect(latest.presentedCount).toBe(2);
    paint({
      isDiscoverScope: false,
      acceptedRows: EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS as RowEx[],
    });
    expect(latest.stagingActive).toBe(false);
    expect(latest.presentedCount).toBe(0);
    paint({ isDiscoverScope: true, acceptedRows: accepted });
    expect(latest.presentedCount).toBeGreaterThan(0);
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
  });

  it("cancellation still clears prefix on cancelKey change", () => {
    paint({
      acceptedRows: makeRows(12),
      cancelKey: "u|events|0",
    });
    act(() => flushFrames(rafQueue, 10));
    paint({
      acceptedRows: makeRows(12, "filt"),
      cancelKey: "u|plans|0",
    });
    act(() => flushFrames(rafQueue, 40));
    expect(latest.ids[0]).toBe("filt-0");
  });

  it("shallow ref equality treats same elements as equal", () => {
    const a = makeRows(3);
    expect(areDiscoverAcceptedRowRefsEqual(a, a)).toBe(true);
    expect(areDiscoverAcceptedRowRefsEqual(a, [...a])).toBe(true);
    expect(areDiscoverAcceptedRowRefsEqual(a, makeRows(3))).toBe(false);
    expect(areDiscoverAcceptedRowRefsEqual([], [])).toBe(true);
  });

  it("2R: staging ON equivalent array wrappers do not restart after complete", () => {
    __setDiscoverLoadPresentDebugFlagForTests(true);
    const accepted = makeRows(20);
    paint({ acceptedRows: accepted });
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
    const sessionsBefore = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    const base = renderCount;
    for (let i = 0; i < 25; i += 1) {
      paint({ acceptedRows: accepted.map((r) => r) });
    }
    act(() => {
      flushFrames(rafQueue, 10);
    });
    const sessionsAfter = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    expect(sessionsAfter).toBe(sessionsBefore);
    expect(latest.presentedCount).toBe(20);
    expect(renderCount - base).toBeLessThan(40);
  });

  it("2S: staging-ON same-ID content refreshes after complete without restart", () => {
    __setDiscoverLoadPresentDebugFlagForTests(true);
    const many = makeRows(20).map((r, i) =>
      i === 0 ? { ...r, caption: "one" } : r
    );
    paint({ acceptedRows: many });
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
    expect(latestCaption).toBe("one");
    const sessionsBefore = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    const manyUpdated = many.map((r, i) =>
      i === 0 ? { opportunity_id: r.opportunity_id, caption: "two" } : { ...r }
    );
    paint({ acceptedRows: manyUpdated });
    act(() => {
      flushFrames(rafQueue, 10);
    });
    const sessionsAfter = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    expect(latest.ids[0]).toBe(many[0]!.opportunity_id);
    expect(latest.presentedCount).toBe(20);
    expect(latestCaption).toBe("two");
    expect(sessionsAfter).toBe(sessionsBefore);
  });

  it("2S: active staging refreshes presented prefix without revealing pending", () => {
    __setDiscoverLoadPresentDebugFlagForTests(true);
    const many = makeRows(20).map((r, i) =>
      i === 0 ? { ...r, caption: "one" } : r
    );
    paint({ acceptedRows: many });
    expect(latest.presentedCount).toBe(2);
    expect(latest.stagingActive).toBe(true);
    expect(latestCaption).toBe("one");
    const sessionsBefore = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    const countBefore = latest.presentedCount;
    const manyUpdated = many.map((r, i) =>
      i === 0
        ? { opportunity_id: r.opportunity_id, caption: "two", status: "live" }
        : { ...r }
    );
    paint({ acceptedRows: manyUpdated });
    expect(latest.presentedCount).toBe(countBefore);
    expect(latestCaption).toBe("two");
    expect(latest.stagingActive).toBe(true);
    const sessionsMid = getDiscoverLoadPresentTimeline().filter(
      (e) => e.type === "discover_staged_session_start"
    ).length;
    expect(sessionsMid).toBe(sessionsBefore);
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
    expect(latestCaption).toBe("two");
    expect(latest.ids).toEqual(many.map((r) => r.opportunity_id));
  });

  it("2S: equivalent wrappers stay bounded; content update is one-shot", () => {
    const accepted = makeRows(20).map((r, i) =>
      i === 0 ? { ...r, caption: "one" } : r
    );
    paint({ acceptedRows: accepted });
    act(() => flushFrames(rafQueue, 40));
    expect(latestCaption).toBe("one");
    const base = renderCount;
    for (let i = 0; i < 20; i += 1) {
      paint({ acceptedRows: accepted.map((r) => r) });
    }
    expect(renderCount - base).toBeLessThan(30);
    expect(latest.presentedCount).toBe(20);
    const updated = accepted.map((r, i) =>
      i === 0 ? { ...r, caption: "two" } : r
    );
    const beforeUpdate = renderCount;
    paint({ acceptedRows: updated });
    expect(latestCaption).toBe("two");
    // One parent paint + at most one content refresh commit.
    expect(renderCount - beforeUpdate).toBeLessThan(4);
    const after = renderCount;
    for (let i = 0; i < 15; i += 1) {
      paint({ acceptedRows: updated.map((r) => r) });
    }
    expect(renderCount - after).toBeLessThan(25);
    expect(latestCaption).toBe("two");
  });

  it("2S: pagination append continues progressive reveal after content refresh", () => {
    __setDiscoverLoadPresentDebugFlagForTests(true);
    const page1 = makeRows(20).map((r, i) =>
      i === 0 ? { ...r, caption: "one" } : r
    );
    paint({ acceptedRows: page1 });
    expect(latest.presentedCount).toBe(2);
    // Two frame boundaries per chunk wait.
    act(() => flushFrames(rafQueue, 2));
    const midCount = latest.presentedCount;
    expect(midCount).toBeGreaterThan(2);
    expect(midCount).toBeLessThan(20);
    const page1Fresh = page1.map((r, i) =>
      i === 0 ? { ...r, caption: "two" } : { ...r }
    );
    paint({ acceptedRows: page1Fresh });
    expect(latest.presentedCount).toBe(midCount);
    expect(latestCaption).toBe("two");
    const page2 = [
      ...page1Fresh,
      ...makeRows(8, "p2").map((r) => ({ ...r, caption: "tail" })),
    ];
    paint({ acceptedRows: page2 });
    expect(latest.presentedCount).toBeGreaterThanOrEqual(midCount);
    expect(latest.presentedCount).toBeLessThan(page2.length);
    expect(latestCaption).toBe("two");
    act(() => flushFrames(rafQueue, 50));
    expect(latest.presentedCount).toBe(28);
    expect(latest.ids[0]).toBe(page1[0]!.opportunity_id);
    expect(latest.ids[20]).toBe("p2-0");
  });

  it("2S: cancelKey still clears after same-ID content refresh", () => {
    const many = makeRows(12).map((r, i) =>
      i === 0 ? { ...r, caption: "one" } : r
    );
    paint({ acceptedRows: many, cancelKey: "u|events|0" });
    act(() => flushFrames(rafQueue, 6));
    paint({
      acceptedRows: many.map((r, i) =>
        i === 0 ? { ...r, caption: "two" } : { ...r }
      ),
      cancelKey: "u|events|0",
    });
    expect(latestCaption).toBe("two");
    paint({
      acceptedRows: makeRows(12, "filt").map((r, i) =>
        i === 0 ? { ...r, caption: "filt" } : r
      ),
      cancelKey: "u|plans|0",
    });
    act(() => flushFrames(rafQueue, 40));
    expect(latest.ids[0]).toBe("filt-0");
    expect(latestCaption).toBe("filt");
  });

  it("2R: Discover→Plans→Discover bounded with staging ON", () => {
    const accepted = makeRows(20);
    paint({ isDiscoverScope: true, acceptedRows: accepted });
    const t0 = renderCount;
    paint({
      isDiscoverScope: false,
      acceptedRows: EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS as RowEx[],
    });
    for (let i = 0; i < 20; i += 1) {
      paint({
        isDiscoverScope: false,
        acceptedRows: EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS as RowEx[],
      });
    }
    paint({ isDiscoverScope: true, acceptedRows: accepted });
    act(() => {
      flushFrames(rafQueue, 40);
    });
    expect(latest.presentedCount).toBe(20);
    expect(renderCount - t0).toBeLessThan(80);
  });

  it("2R: Discover→Plans→Discover bounded with staging OFF", () => {
    __setDiscoverStagedPresentForTests(false);
    const accepted = makeRows(8);
    paint({ isDiscoverScope: true, acceptedRows: accepted });
    const t0 = renderCount;
    for (let i = 0; i < 20; i += 1) {
      paint({
        isDiscoverScope: false,
        acceptedRows: EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS as RowEx[],
      });
    }
    paint({ isDiscoverScope: true, acceptedRows: accepted });
    expect(latest.presentedCount).toBe(8);
    expect(latest.stagingActive).toBe(false);
    expect(renderCount - t0).toBeLessThan(50);
  });

  it("2R: cancelKey clears with stable empty constant", () => {
    paint({
      acceptedRows: makeRows(12),
      cancelKey: "u|events|0",
    });
    act(() => flushFrames(rafQueue, 8));
    paint({
      acceptedRows: makeRows(12, "next"),
      cancelKey: "u|events|1",
    });
    expect(latest.ids.some((id) => id.startsWith("id-"))).toBe(false);
    act(() => flushFrames(rafQueue, 40));
    expect(latest.ids[0]).toBe("next-0");
  });
});
