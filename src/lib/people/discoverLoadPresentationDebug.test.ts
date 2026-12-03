/**
 * @vitest-environment jsdom
 * DEV People Discover load→presentation diagnostics — observation only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DISCOVER_LOAD_PRESENT_DEBUG_FLAG,
  __resetDiscoverLoadPresentDebugForTests,
  __setDiscoverLoadPresentDebugFlagForTests,
  getDiscoverLoadPresentSummary,
  getDiscoverLoadPresentTimeline,
  isDiscoverLoadPresentDebugEnabled,
  noteDiscoverLoadCacheHit,
  noteDiscoverLoadCandidatesAccepted,
  noteDiscoverLoadCandidatesDiscarded,
  noteDiscoverLoadReactCommit,
  noteDiscoverLoadRequestStart,
  noteDiscoverLoadRpcComplete,
  noteDiscoverLoadSkeleton,
  noteDiscoverLoadTabVisibility,
} from "./discoverLoadPresentationDebug";
import {
  __resetEchoFeedDebugForTests,
  __setEchoFeedDebugDevForTests,
  installEchoFeedDebug,
} from "../echoFeedDebug";

describe("discoverLoadPresentationDebug", () => {
  beforeEach(() => {
    __resetDiscoverLoadPresentDebugForTests();
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(true);
    __setDiscoverLoadPresentDebugFlagForTests(true);
    installEchoFeedDebug();
  });

  afterEach(() => {
    __resetDiscoverLoadPresentDebugForTests();
    __resetEchoFeedDebugForTests();
    vi.restoreAllMocks();
  });

  it("1. flag defaults off without override", () => {
    __setDiscoverLoadPresentDebugFlagForTests(null);
    expect(DISCOVER_LOAD_PRESENT_DEBUG_FLAG).toBe("DBG_DISCOVER_LOAD_PRESENT");
    expect(isDiscoverLoadPresentDebugEnabled()).toBe(false);
  });

  it("2. records request → rpc → accept → commit → paint opportunity", () => {
    const queue: FrameRequestCallback[] = [];
    const raf = (cb: FrameRequestCallback) => {
      queue.push(cb);
      return queue.length;
    };
    vi.stubGlobal("requestAnimationFrame", raf);

    const attemptId = noteDiscoverLoadRequestStart({
      generation: 1,
      reason: "cold",
      force: false,
      background: false,
      peopleActive: true,
    });
    noteDiscoverLoadRpcComplete({
      attemptId,
      generation: 1,
      candidateCount: 20,
      hasMore: true,
      ok: true,
    });
    noteDiscoverLoadCandidatesAccepted({
      attemptId,
      generation: 1,
      candidateCount: 20,
      source: "rpc",
    });
    // Commit is layout-driven — not at setter time.
    expect(
      getDiscoverLoadPresentTimeline().some(
        (e) => e.type === "discover_load_react_commit"
      )
    ).toBe(false);

    noteDiscoverLoadReactCommit({ renderedRowCount: 12 });
    expect(
      getDiscoverLoadPresentTimeline().map((e) => e.type)
    ).toEqual(
      expect.arrayContaining([
        "discover_load_attempt_start",
        "discover_load_request_start",
        "discover_load_rpc_complete",
        "discover_load_candidates_accepted",
        "discover_load_react_commit",
      ])
    );

    // Double-rAF paint opportunity
    expect(queue.length).toBeGreaterThanOrEqual(1);
    queue.shift()!(0);
    expect(queue.length).toBeGreaterThanOrEqual(1);
    queue.shift()!(0);
    expect(
      getDiscoverLoadPresentTimeline().some(
        (e) => e.type === "discover_load_paint_opportunity"
      )
    ).toBe(true);

    const summary = getDiscoverLoadPresentSummary();
    expect(summary.attempts.length).toBeGreaterThan(0);
    expect(summary.attempts[0]).toHaveProperty("requestLatencyMs");
    expect(summary.attempts[0]).toHaveProperty("acceptToCommitMs");
  });

  it("3. cache hit path and skeleton/tab notes", () => {
    noteDiscoverLoadCacheHit({ generation: 2, candidateCount: 8 });
    noteDiscoverLoadSkeleton({ visible: true, renderedRowCount: 0 });
    noteDiscoverLoadSkeleton({ visible: false, renderedRowCount: 8 });
    noteDiscoverLoadTabVisibility({ visible: false, generation: 2 });
    const types = getDiscoverLoadPresentTimeline().map((e) => e.type);
    expect(types).toEqual(
      expect.arrayContaining([
        "discover_load_cache_hit",
        "discover_load_candidates_accepted",
        "discover_load_skeleton_show",
        "discover_load_skeleton_hide",
        "discover_load_tab_hidden",
      ])
    );
  });

  it("4. discarded stale generation is recorded", () => {
    const id = noteDiscoverLoadRequestStart({
      generation: 3,
      reason: "load_more",
    });
    noteDiscoverLoadCandidatesDiscarded({
      attemptId: id,
      generation: 3,
      reason: "stale_generation",
    });
    expect(
      getDiscoverLoadPresentTimeline().some(
        (e) =>
          e.type === "discover_load_candidates_discarded" &&
          e.detail?.reason === "stale_generation"
      )
    ).toBe(true);
  });

  it("5. disabled flag records nothing", () => {
    __setDiscoverLoadPresentDebugFlagForTests(false);
    noteDiscoverLoadRequestStart({ generation: 1, reason: "cold" });
    expect(getDiscoverLoadPresentTimeline()).toEqual([]);
  });

  it("6. __echoDebug.discoverLoad is wired", () => {
    expect(typeof window.__echoDebug?.discoverLoad).toBe("function");
    noteDiscoverLoadRequestStart({ generation: 1, reason: "cold" });
    const snap = window.__echoDebug!.discoverLoad();
    expect(snap).toHaveProperty("timeline");
    expect(snap).toHaveProperty("attempts");
    expect(snap).toHaveProperty("interpretation");
  });

  it("7. People files wire observation-only notes (source)", () => {
    const hook = readFileSync(
      join(process.cwd(), "src/hooks/usePairUpCandidates.ts"),
      "utf8"
    );
    const overlay = readFileSync(
      join(process.cwd(), "src/pages/people/MatchDeckOverlay.tsx"),
      "utf8"
    );
    expect(hook).toContain("noteDiscoverLoadRequestStart");
    expect(hook).toContain("noteDiscoverLoadCandidatesAccepted");
    expect(hook).toContain("noteDiscoverLoadCandidatesDiscarded");
    expect(hook).toContain("noteDiscoverLoadCacheHit");
    expect(overlay).toContain("noteDiscoverLoadReactCommit");
    expect(overlay).toContain("noteDiscoverLoadSkeleton");
    expect(overlay).toContain("DBG_DISCOVER_LOAD_PRESENT");
    // Must not change fetch/order APIs in this diagnostic.
    expect(hook).toContain("listPairUpCandidates");
    expect(overlay).not.toContain("VITE_HOME_STAGED_PRESENT");
  });

  it("8. timeline omits raw opportunity ids", () => {
    noteDiscoverLoadCandidatesAccepted({
      generation: 1,
      candidateCount: 5,
      source: "rpc",
    });
    const json = JSON.stringify(getDiscoverLoadPresentTimeline());
    expect(json).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
    );
  });

  it("9. surface lanes isolate pending commits (Combined vs pair_up)", () => {
    noteDiscoverLoadRequestStart({
      generation: 10,
      reason: "cold",
      surface: "combined",
    });
    noteDiscoverLoadCandidatesAccepted({
      generation: 10,
      candidateCount: 20,
      source: "rpc",
      surface: "combined",
    });
    noteDiscoverLoadRequestStart({
      generation: 3,
      reason: "cold",
      surface: "pair_up",
    });
    noteDiscoverLoadCandidatesAccepted({
      generation: 3,
      candidateCount: 8,
      source: "rpc",
      surface: "pair_up",
    });
    // Discover-lane commit must not consume Combined accept.
    noteDiscoverLoadReactCommit({
      renderedRowCount: 8,
      surface: "discover",
    });
    expect(
      getDiscoverLoadPresentTimeline().some(
        (e) => e.type === "discover_load_react_commit"
      )
    ).toBe(false);

    noteDiscoverLoadReactCommit({
      renderedRowCount: 12,
      surface: "combined",
    });
    const combinedCommit = getDiscoverLoadPresentTimeline().find(
      (e) =>
        e.type === "discover_load_react_commit" &&
        e.detail?.surface === "combined"
    );
    expect(combinedCommit?.detail?.acceptedCount).toBe(20);

    noteDiscoverLoadReactCommit({
      renderedRowCount: 8,
      surface: "pair_up",
    });
    expect(
      getDiscoverLoadPresentTimeline().some(
        (e) =>
          e.type === "discover_load_react_commit" &&
          e.detail?.surface === "pair_up"
      )
    ).toBe(true);
  });
});
