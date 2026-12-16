/**
 * Home Feed staged presentation — planning, enablement, frame gating, commit attribution.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HOME_FEED_STAGED_FIRST_CHUNK,
  HOME_FEED_STAGED_FRAME_BOUNDARIES,
  HOME_FEED_STAGED_MAX_CHUNKS,
  HOME_FEED_STAGED_PRESENT_ENV,
  HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES,
  type HomeFeedStagedPendingCommit,
  __setHomeFeedStagedPresentForTests,
  isHomeFeedStagedPresentationEnabled,
  isTabActivationWorkReady,
  parseHomeFeedStagedPresentEnv,
  planHomeFeedPresentationChunks,
  scheduleAfterAnimationFrames,
  shouldApplyStagedItemsAppend,
  shouldUseHomeFeedStagedPresentation,
  armStagedPresentationFinalEpoch,
  beginStagedPresentationSettlement,
  consumeStagedPresentationSettlement,
  sliceItemsIntoPresentationChunks,
  takeStagedCommitsReadyForReactCommit,
} from "./progressiveFeedStagedPresentation";

describe("progressiveFeedStagedPresentation", () => {
  afterEach(() => {
    __setHomeFeedStagedPresentForTests(null);
  });

  it("1. plans bounded chunks preserving total count (15 → 3+6+6)", () => {
    const sizes = planHomeFeedPresentationChunks(15);
    expect(sizes).toEqual([3, 6, 6]);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(15);
    expect(sizes.length).toBeLessThanOrEqual(HOME_FEED_STAGED_MAX_CHUNKS);
    expect(sizes[0]).toBe(HOME_FEED_STAGED_FIRST_CHUNK);
  });

  it("2. small pages stay single-chunk", () => {
    expect(planHomeFeedPresentationChunks(3)).toEqual([3]);
    expect(planHomeFeedPresentationChunks(2)).toEqual([2]);
    expect(planHomeFeedPresentationChunks(0)).toEqual([]);
  });

  it("3. slices preserve order without duplicates", () => {
    const items = Array.from({ length: 15 }, (_, i) => ({ id: `p${i}` }));
    const chunks = sliceItemsIntoPresentationChunks(
      items,
      planHomeFeedPresentationChunks(15)
    );
    expect(chunks.map((c) => c.map((x) => x.id))).toEqual([
      ["p0", "p1", "p2"],
      ["p3", "p4", "p5", "p6", "p7", "p8"],
      ["p9", "p10", "p11", "p12", "p13", "p14"],
    ]);
    const flat = chunks.flat().map((x) => x.id);
    expect(new Set(flat).size).toBe(15);
  });

  it("4. Home staged presentation enabled by default", () => {
    __setHomeFeedStagedPresentForTests(null);
    expect(parseHomeFeedStagedPresentEnv(undefined)).toBe(true);
    expect(parseHomeFeedStagedPresentEnv("")).toBe(true);
    expect(parseHomeFeedStagedPresentEnv("true")).toBe(true);
    expect(parseHomeFeedStagedPresentEnv("1")).toBe(true);
    // Without test override, live gate follows env parse (unset → on).
    expect(isHomeFeedStagedPresentationEnabled()).toBe(
      parseHomeFeedStagedPresentEnv(import.meta.env.VITE_HOME_STAGED_PRESENT)
    );
  });

  it("5. build-time switch OFF restores batch mode", () => {
    expect(parseHomeFeedStagedPresentEnv("false")).toBe(false);
    expect(parseHomeFeedStagedPresentEnv("0")).toBe(false);
    __setHomeFeedStagedPresentForTests(false);
    expect(isHomeFeedStagedPresentationEnabled()).toBe(false);
    expect(
      shouldUseHomeFeedStagedPresentation({
        enabled: false,
        errorPresentation: "home",
        tabId: "home",
        pageItemCount: 15,
      })
    ).toBe(false);
  });

  it("6. non-Home consumers remain on batch path", () => {
    expect(
      shouldUseHomeFeedStagedPresentation({
        enabled: true,
        errorPresentation: "home",
        tabId: "home",
        pageItemCount: 15,
      })
    ).toBe(true);
    expect(
      shouldUseHomeFeedStagedPresentation({
        enabled: true,
        errorPresentation: "default",
        tabId: "home",
        pageItemCount: 15,
      })
    ).toBe(false);
    expect(
      shouldUseHomeFeedStagedPresentation({
        enabled: true,
        errorPresentation: "home",
        tabId: "profile",
        pageItemCount: 15,
      })
    ).toBe(false);
    expect(
      shouldUseHomeFeedStagedPresentation({
        enabled: true,
        errorPresentation: "home",
        tabId: "home",
        pageItemCount: 3,
      })
    ).toBe(false);
  });

  it("7. ProgressiveFeed keeps DEV-only chunk diagnostics + production enable path", () => {
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8"
    );
    expect(feed).toContain("commitAcceptedPageItems");
    expect(feed).toContain("stagedPresentingRef");
    expect(feed).toContain("cancelStagedPresentation");
    expect(feed).toContain("staged_presenting");
    expect(feed).toContain("!stagedPresentingRef.current");
    expect(feed).toContain("presentation_chunk_enqueued");
    expect(feed).toContain("presentation_chunk_react_commit");
    expect(feed).toContain("presentation_chunk_paint_opportunity");
    expect(feed).toContain("HOME_FEED_STAGED_FRAME_BOUNDARIES");
    expect(feed).toContain("scheduleAfterAnimationFrames");
    expect(feed).toContain("isHomeFeedStagedPresentationEnabled");
    // Diagnostics gated; enablement is not DEV-only.
    expect(feed).toContain('echoDebugNote("presentation_chunk_enqueued"');
    expect(feed).toContain(
      "if (import.meta.env.DEV) {\n          echoDebugNote(\"presentation_chunk_enqueued\""
    );
    expect(feed).toContain("if (!import.meta.env.DEV) return;");
    expect(feed).toContain("stagedPendingCommitsRef.current.length === 0");
  });

  it("8. env constant + rollback docs (no legacy DBG_HOME_FEED_STAGED_PRESENT)", () => {
    expect(HOME_FEED_STAGED_PRESENT_ENV).toBe("VITE_HOME_STAGED_PRESENT");
    expect(HOME_FEED_STAGED_FRAME_BOUNDARIES).toBe(2);
    const mod = readFileSync(
      join(process.cwd(), "src/lib/progressiveFeedStagedPresentation.ts"),
      "utf8"
    );
    expect(mod).toContain("VITE_HOME_STAGED_PRESENT=false");
    expect(mod).toContain("parseHomeFeedStagedPresentEnv");
    expect(mod).not.toContain("DBG_HOME_FEED_STAGED_PRESENT");
    expect(mod).not.toContain("HOME_FEED_STAGED_PRESENT_FLAG");
    // Must not require DEV for enablement.
    expect(mod).not.toMatch(
      /isHomeFeedStagedPresentationEnabled[\s\S]*?if \(!import\.meta\.env\.DEV\) return false/
    );
  });

  it("9. chunk 1 cannot run before two animation-frame boundaries", () => {
    const queue: FrameRequestCallback[] = [];
    let nextId = 1;
    const raf = (cb: FrameRequestCallback) => {
      queue.push(cb);
      return nextId++;
    };
    const caf = vi.fn();
    let ran = false;
    scheduleAfterAnimationFrames(
      HOME_FEED_STAGED_FRAME_BOUNDARIES,
      () => {
        ran = true;
      },
      { raf, caf }
    );

    expect(ran).toBe(false);
    queue.shift()!(0);
    expect(ran).toBe(false);
    queue.shift()!(0);
    expect(ran).toBe(true);
  });

  it("10. cancelling frame chain prevents run and cancels both rAF ids", () => {
    const queue: FrameRequestCallback[] = [];
    let nextId = 1;
    const live = new Map<number, FrameRequestCallback>();
    const raf = (cb: FrameRequestCallback) => {
      const id = nextId++;
      live.set(id, cb);
      queue.push(cb);
      return id;
    };
    const caf = (id: number) => {
      live.delete(id);
    };
    let ran = false;
    const cancel = scheduleAfterAnimationFrames(
      HOME_FEED_STAGED_FRAME_BOUNDARIES,
      () => {
        ran = true;
      },
      { raf, caf }
    );

    queue.shift()!(0);
    cancel();
    expect(live.size).toBe(0);
    while (queue.length) queue.shift()!(0);
    expect(ran).toBe(false);
  });

  it("11. react-commit helper attributes FIFO slices; stale token drops", () => {
    const pending: HomeFeedStagedPendingCommit[] = [
      {
        token: 1,
        chunkIndex: 0,
        chunkSize: 3,
        itemsLengthBefore: 0,
        pageAcceptedAt: 0,
        enqueuedAt: 0,
        totalChunks: 3,
      },
      {
        token: 1,
        chunkIndex: 1,
        chunkSize: 6,
        itemsLengthBefore: 3,
        pageAcceptedAt: 0,
        enqueuedAt: 1,
        totalChunks: 3,
      },
    ];
    expect(
      takeStagedCommitsReadyForReactCommit(pending, 0, 0, 1).ready
    ).toEqual([]);
    expect(
      takeStagedCommitsReadyForReactCommit(pending, 3, 0, 1).ready.map(
        (r) => r.chunkIndex
      )
    ).toEqual([0]);
    expect(
      takeStagedCommitsReadyForReactCommit(pending, 9, 0, 1).ready.map(
        (r) => r.chunkIndex
      )
    ).toEqual([0, 1]);
    expect(
      takeStagedCommitsReadyForReactCommit(
        [
          {
            token: 1,
            chunkIndex: 0,
            chunkSize: 3,
            itemsLengthBefore: 0,
            pageAcceptedAt: 0,
            enqueuedAt: 0,
            totalChunks: 1,
          },
        ],
        3,
        0,
        2
      ).ready
    ).toEqual([]);
  });

  it("12. production enablement does not depend on localStorage debug flag (source)", () => {
    const mod = readFileSync(
      join(process.cwd(), "src/lib/progressiveFeedStagedPresentation.ts"),
      "utf8"
    );
    expect(mod).toContain("VITE_HOME_STAGED_PRESENT");
    expect(mod).not.toContain("localStorage");
    expect(mod).not.toContain("DBG_HOME_FEED_STAGED_PRESENT");
  });

  it("13. a queued stale chunk does not modify a newer population", () => {
    const newer = ["n1", "n2"];
    const applyQueuedChunk = (prev: readonly string[]) => {
      if (
        !shouldApplyStagedItemsAppend({
          sessionToken: 1,
          activeToken: 2,
          visible: true,
          mounted: true,
        })
      ) {
        return prev;
      }
      return prev.concat(["stale"]);
    };
    expect(applyQueuedChunk(newer)).toBe(newer);
  });

  it("14. N3a: staged append applies only when token+visibility+mounted match", () => {
    expect(
      shouldApplyStagedItemsAppend({
        sessionToken: 3,
        activeToken: 3,
        visible: true,
        mounted: true,
      })
    ).toBe(true);
    expect(
      shouldApplyStagedItemsAppend({
        sessionToken: 3,
        activeToken: 4,
        visible: true,
        mounted: true,
      })
    ).toBe(false);
    expect(
      shouldApplyStagedItemsAppend({
        sessionToken: 3,
        activeToken: 3,
        visible: false,
        mounted: true,
      })
    ).toBe(false);
    expect(
      shouldApplyStagedItemsAppend({
        sessionToken: 3,
        activeToken: 3,
        visible: true,
        mounted: false,
      })
    ).toBe(false);
  });

  it("14. N3a: tab activation work ready only when visible and gate open", () => {
    expect(
      isTabActivationWorkReady({ visible: true, activationReady: true })
    ).toBe(true);
    expect(
      isTabActivationWorkReady({ visible: true, activationReady: false })
    ).toBe(false);
    expect(
      isTabActivationWorkReady({ visible: false, activationReady: true })
    ).toBe(false);
    expect(HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES).toBe(
      HOME_FEED_STAGED_FRAME_BOUNDARIES
    );
  });

  it("15. N3a: activation gate uses the same double-rAF boundary helper", () => {
    const queue: FrameRequestCallback[] = [];
    let nextId = 1;
    const raf = (cb: FrameRequestCallback) => {
      queue.push(cb);
      return nextId++;
    };
    let opened = false;
    scheduleAfterAnimationFrames(
      HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES,
      () => {
        opened = true;
      },
      { raf }
    );
    expect(opened).toBe(false);
    queue.shift()!(0);
    expect(opened).toBe(false);
    queue.shift()!(0);
    expect(opened).toBe(true);
  });
});

describe("staged presentation settles on the final commit", () => {
  it("final enqueue arms completion and does not settle", () => {
    const settlement = beginStagedPresentationSettlement(3);
    armStagedPresentationFinalEpoch(settlement, 3, 4);
    expect(settlement.finalEpoch).toBe(4);
    expect(settlement.settled).toBe(false);
    expect(
      consumeStagedPresentationSettlement({
        settlement,
        activeToken: 3,
        presentationEpoch: 3,
      })
    ).toBe(false);
    expect(settlement.settled).toBe(false);
  });

  it("the matching commit settles once and can publish the committed rows", () => {
    const settlement = beginStagedPresentationSettlement(3);
    armStagedPresentationFinalEpoch(settlement, 3, 4);
    const committed = ["a", "b", "c", "d", "e", "f"];
    let snapshot: string[] | null = null;
    let settlements = 0;
    const finish = (epoch: number) => {
      const done = consumeStagedPresentationSettlement({
        settlement,
        activeToken: 3,
        presentationEpoch: epoch,
      });
      if (!done) return;
      settlements += 1;
      snapshot = committed;
    };
    finish(4);
    finish(4);
    expect(settlements).toBe(1);
    expect(snapshot).toEqual(committed);
  });

  it("a superseded token cannot settle the newer session", () => {
    const newer = beginStagedPresentationSettlement(8);
    armStagedPresentationFinalEpoch(newer, 8, 2);
    const stale = beginStagedPresentationSettlement(7);
    armStagedPresentationFinalEpoch(stale, 7, 2);
    expect(
      consumeStagedPresentationSettlement({
        settlement: stale,
        activeToken: 8,
        presentationEpoch: 2,
      })
    ).toBe(false);
    expect(stale.settled).toBe(false);
    expect(
      consumeStagedPresentationSettlement({
        settlement: newer,
        activeToken: 8,
        presentationEpoch: 2,
      })
    ).toBe(true);
  });

  it("a cancelled session does not settle and does not stay armed", () => {
    const settlement = beginStagedPresentationSettlement(1);
    armStagedPresentationFinalEpoch(settlement, 1, 1);
    settlement.settled = true;
    expect(
      consumeStagedPresentationSettlement({
        settlement,
        activeToken: 1,
        presentationEpoch: 1,
      })
    ).toBe(false);
    expect(
      consumeStagedPresentationSettlement({
        settlement: null,
        activeToken: 2,
        presentationEpoch: 1,
      })
    ).toBe(false);
  });

  it("an explicit refresh uses a new token and a new epoch", () => {
    const first = beginStagedPresentationSettlement(1);
    armStagedPresentationFinalEpoch(first, 1, 1);
    consumeStagedPresentationSettlement({
      settlement: first,
      activeToken: 1,
      presentationEpoch: 1,
    });
    const refresh = beginStagedPresentationSettlement(2);
    armStagedPresentationFinalEpoch(refresh, 2, 2);
    expect(
      consumeStagedPresentationSettlement({
        settlement: refresh,
        activeToken: 2,
        presentationEpoch: 1,
      })
    ).toBe(false);
    expect(
      consumeStagedPresentationSettlement({
        settlement: refresh,
        activeToken: 2,
        presentationEpoch: 2,
      })
    ).toBe(true);
  });

  it("Home completion is wired to the commit epoch, not the enqueue callback", () => {
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8"
    );
    expect(feed).toContain("armFinalCommit(token)");
    expect(feed).toContain('signal: "react_commit"');
    expect(feed).toContain("onPresentationSettled?.(committed)");
    expect(feed).not.toMatch(/onPresentationSettled\?\.\(\s*\)/);
    expect(feed).toContain("setCachedItems(committed)");
  });
});
