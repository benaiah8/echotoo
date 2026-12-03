/**
 * @vitest-environment jsdom
 * DEV Home Feed stall timeline — correlation ids + required event names.
 * Observation-only: must not imply pagination behavior changes.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ECHO_FEED_STALL_TIMELINE_TYPES,
  __echoFeedDebugEventCountForTests,
  __resetEchoFeedDebugForTests,
  __setEchoFeedDebugDevForTests,
  allocateEchoFeedLoadAttemptId,
  echoDebugNote,
  echoDebugNoteFooterSkeleton,
  echoDebugNotePageAppendCommit,
  echoDebugNotePageAppendPaint,
  echoDebugNotePageAppendPending,
  getEchoFeedStallTimeline,
  installEchoFeedDebug,
} from "./echoFeedDebug";

describe("echoFeedStallTimeline", () => {
  beforeEach(() => {
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(true);
    installEchoFeedDebug();
  });

  afterEach(() => {
    __resetEchoFeedDebugForTests();
  });

  it("1. allocates attempt ids only when enabled", () => {
    expect(allocateEchoFeedLoadAttemptId()).toMatch(/^lm-\d+$/);
    __setEchoFeedDebugDevForTests(false);
    expect(allocateEchoFeedLoadAttemptId()).toBe("");
  });

  it("2. timeline correlates one attempt across required stall events", () => {
    const attemptId = allocateEchoFeedLoadAttemptId();
    echoDebugNote(
      "observer_fire",
      { attemptId, intersecting: true, canLoad: true, visibleCount: 15 },
      "pf-1"
    );
    echoDebugNote(
      "load_more_requested",
      { attemptId, offset: 15, visibleCount: 15 },
      "pf-1"
    );
    echoDebugNote(
      "load_more_lease",
      { attemptId, phase: "acquired", loadGeneration: 4 },
      "pf-1"
    );
    echoDebugNote(
      "feed_request_start",
      { attemptId, requestId: attemptId, offset: 15, loadGeneration: 4 },
      "pf-1"
    );
    echoDebugNote(
      "feed_request_end",
      {
        attemptId,
        requestId: attemptId,
        executionMs: 42,
        outcome: "success",
        lateAfterLeaseExpiry: false,
      },
      "pf-1"
    );
    echoDebugNote(
      "page_accepted",
      { attemptId, delivered: 15, visibleCountBefore: 15 },
      "pf-1"
    );
    echoDebugNotePageAppendPending("pf-1", {
      delivered: 15,
      loadGeneration: 4,
      offset: 15,
      prevItemsLength: 15,
      attemptId,
    });
    expect(
      echoDebugNotePageAppendCommit("pf-1", {
        itemsLength: 30,
        loadGeneration: 4,
      })
    ).toBe(true);
    echoDebugNotePageAppendPaint("pf-1", {
      mountedRows: 30,
      label: "double-rAF",
    });
    echoDebugNoteFooterSkeleton("pf-1", true);
    echoDebugNoteFooterSkeleton("pf-1", false);

    const tl = getEchoFeedStallTimeline(attemptId);
    expect(tl.map((e) => e.type)).toEqual(
      expect.arrayContaining([
        "observer_fire",
        "load_more_requested",
        "load_more_lease",
        "feed_request_start",
        "feed_request_end",
        "page_accepted",
        "page_append_commit",
        "page_append_paint",
      ])
    );
    expect(tl[0].dtMs).toBe(0);
    expect(tl.every((e) => typeof e.dtMs === "number")).toBe(true);
    const paint = tl.find((e) => e.type === "page_append_paint");
    expect(paint?.detail?.attemptId).toBe(attemptId);

    const skeletons = window.__echoDebug!.events(40).filter(
      (e) => e.type === "skeleton_show" || e.type === "skeleton_hide"
    );
    expect(skeletons.map((e) => e.type)).toEqual([
      "skeleton_show",
      "skeleton_hide",
    ]);
  });

  it("3. late discard after lease expiry keeps the same attemptId", () => {
    const attemptId = allocateEchoFeedLoadAttemptId();
    echoDebugNote(
      "load_more_lease",
      { attemptId, phase: "expired", timeoutMs: 25000 },
      "pf-1"
    );
    echoDebugNote(
      "feed_request_end",
      {
        attemptId,
        executionMs: 31200,
        outcome: "success",
        lateAfterLeaseExpiry: true,
      },
      "pf-1"
    );
    echoDebugNote(
      "page_discarded",
      {
        attemptId,
        reason: "generation_mismatch",
        lateAfterLeaseExpiry: true,
      },
      "pf-1"
    );
    const tl = window.__echoDebug!.timeline!(attemptId);
    expect(tl.map((e) => e.type)).toEqual([
      "load_more_lease",
      "feed_request_end",
      "page_discarded",
    ]);
    expect(tl[tl.length - 1]?.detail?.lateAfterLeaseExpiry).toBe(true);
  });

  it("4. empty_page_chain links parent and child attempts", () => {
    const parent = allocateEchoFeedLoadAttemptId();
    const child = allocateEchoFeedLoadAttemptId();
    echoDebugNote(
      "empty_page_chain",
      {
        attemptId: child,
        parentAttemptId: parent,
        emptyStreak: 1,
        offset: 30,
      },
      "pf-1"
    );
    const byParent = getEchoFeedStallTimeline(parent);
    expect(byParent).toHaveLength(1);
    expect(byParent[0].type).toBe("empty_page_chain");
    expect(byParent[0].detail?.attemptId).toBe(child);
  });

  it("5. production gate: no timeline / no attempt ids", () => {
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(false);
    installEchoFeedDebug();
    expect(allocateEchoFeedLoadAttemptId()).toBe("");
    echoDebugNote("observer_fire", { intersecting: true });
    expect(__echoFeedDebugEventCountForTests()).toBe(0);
    expect(getEchoFeedStallTimeline()).toEqual([]);
    expect(window.__echoDebug).toBeUndefined();
  });

  it("6. stall type inventory includes required timeline names", () => {
    expect(ECHO_FEED_STALL_TIMELINE_TYPES).toEqual(
      expect.arrayContaining([
        "observer_fire",
        "load_more_requested",
        "load_more_lease",
        "feed_request_start",
        "feed_request_end",
        "page_accepted",
        "page_discarded",
        "empty_page_chain",
        "skeleton_show",
        "skeleton_hide",
        "page_append_paint",
      ])
    );
  });

  it("7. ProgressiveFeed wires attemptId + feed_request_* (source)", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8"
    );
    expect(feed).toContain("allocateEchoFeedLoadAttemptId");
    expect(feed).toContain("pendingLoadAttemptIdRef");
    expect(feed).toContain('"feed_request_start"');
    expect(feed).toContain('"feed_request_end"');
    expect(feed).toContain('"empty_page_chain"');
    expect(feed).toContain('"page_discarded"');
    expect(feed).toContain('noteLease("acquired"');
    expect(feed).toContain('noteLease("expired"');
    expect(feed).toContain('noteLease("released"');
    expect(feed).toContain('noteLease("denied"');
    expect(feed).toContain("lateAfterLeaseExpiry");
    // Read-only observation: diagnostics must not change lease timeouts.
    expect(feed).toMatch(/isPWAValue \? 30000 : 25000/);
  });
});
