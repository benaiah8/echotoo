import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  clearHiddenEngagementPending,
  createHiddenEngagementPendingMap,
  deleteHiddenEngagementPendingPost,
  dropHiddenEngagementPendingForIds,
  enqueueHiddenEngagementPatch,
  flushHiddenEngagementPatchesToItems,
  isEngagementOnlyPostPatch,
  mergePostPatches,
} from "./hiddenFeedEngagementPatches";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("hiddenFeedEngagementPatches", () => {
  it("classifies engagement-only vs privacy/content patches", () => {
    expect(
      isEngagementOnlyPostPatch({ likeCount: 3, viewerLiked: true })
    ).toBe(true);
    expect(
      isEngagementOnlyPostPatch({
        likeCount: 3,
        visibility: "private",
      })
    ).toBe(false);
    expect(isEngagementOnlyPostPatch({ caption: "x" })).toBe(false);
  });

  it("merges later absolute over earlier delta", () => {
    const merged = mergePostPatches(
      { likesDelta: 1, viewerLiked: true },
      { likeCount: 10, viewerLiked: true }
    );
    expect(merged.likeCount).toBe(10);
    expect(merged.likesDelta).toBeUndefined();
    expect(merged.viewerLiked).toBe(true);
  });

  it("accumulates deltas when no absolute present", () => {
    const merged = mergePostPatches({ likesDelta: 1 }, { likesDelta: 1 });
    expect(merged.likesDelta).toBe(2);
  });

  it("coalesces hidden updates and flushes once without inserting posts", () => {
    const pending = createHiddenEngagementPendingMap();
    const retained = new Set(["a", "b"]);

    expect(
      enqueueHiddenEngagementPatch(pending, "a", { likeCount: 1 }, {
        nextSeq: 1,
        retainedPostIds: retained,
      })
    ).toBe(true);
    expect(
      enqueueHiddenEngagementPatch(pending, "a", { likeCount: 5 }, {
        nextSeq: 2,
        retainedPostIds: retained,
      })
    ).toBe(true);
    expect(
      enqueueHiddenEngagementPatch(pending, "missing", { likeCount: 9 }, {
        nextSeq: 3,
        retainedPostIds: retained,
      })
    ).toBe(false);

    const items = [
      { id: "a", like_count: 0 },
      { id: "b", like_count: 0 },
    ];
    const next = flushHiddenEngagementPatchesToItems(items, pending);
    expect(next).toHaveLength(2);
    expect(next[0]?.like_count).toBe(5);
    expect(next[1]?.like_count).toBe(0);
    expect(pending.size).toBe(0);
  });

  it("ignores stale seq relative to already-queued newer emit", () => {
    const pending = createHiddenEngagementPendingMap();
    const retained = new Set(["a"]);
    enqueueHiddenEngagementPatch(pending, "a", { likeCount: 8 }, {
      nextSeq: 5,
      retainedPostIds: retained,
    });
    expect(
      enqueueHiddenEngagementPatch(pending, "a", { likeCount: 1 }, {
        nextSeq: 4,
        retainedPostIds: retained,
      })
    ).toBe(false);
    expect(pending.get("a")?.patch.likeCount).toBe(8);
  });

  it("delete and soft-refresh head drop prevent reintroducing removed/overwriting fresh rows", () => {
    const pending = createHiddenEngagementPendingMap();
    const retained = new Set(["a", "b"]);
    enqueueHiddenEngagementPatch(pending, "a", { likeCount: 2 }, {
      nextSeq: 1,
      retainedPostIds: retained,
    });
    enqueueHiddenEngagementPatch(pending, "b", { likeCount: 3 }, {
      nextSeq: 2,
      retainedPostIds: retained,
    });
    deleteHiddenEngagementPendingPost(pending, "a");
    dropHiddenEngagementPendingForIds(pending, ["b"]);
    expect(pending.size).toBe(0);

    const afterDelete = flushHiddenEngagementPatchesToItems(
      [{ id: "a", like_count: 0 }],
      createHiddenEngagementPendingMap()
    );
    expect(afterDelete[0]?.like_count).toBe(0);
  });

  it("clear empties pending (logout / unmount)", () => {
    const pending = createHiddenEngagementPendingMap();
    enqueueHiddenEngagementPatch(pending, "a", { likeCount: 1 }, {
      nextSeq: 1,
      retainedPostIds: new Set(["a"]),
    });
    clearHiddenEngagementPending(pending);
    expect(pending.size).toBe(0);
  });
});

describe("ProgressiveFeed hidden engagement source contracts", () => {
  const feed = read("components/ProgressiveFeed.tsx");
  const realtime = read("lib/postEngagementRealtime.ts");

  it("defers engagement-only setItems while hidden and flushes on visible", () => {
    expect(feed).toContain("hiddenFeedEngagementPatches");
    expect(feed).toContain("enqueueHiddenEngagementPatch");
    expect(feed).toContain("flushHiddenEngagementPatchesToItems");
    expect(feed).toContain("!isVisibleRef.current && isEngagementOnlyPostPatch");
    expect(feed).toContain("after-hidden-engagement-flush");
  });

  it("keeps delete and block immediate and clears pending", () => {
    expect(feed).toContain("deleteHiddenEngagementPendingPost");
    expect(feed).toContain("deleteHiddenEngagementPendingByAuthor");
    const deletedAt = feed.indexOf("onPostDeleted((postId) => {");
    expect(deletedAt).toBeGreaterThan(-1);
    const deletedBlock = feed.slice(deletedAt, deletedAt + 200);
    expect(deletedBlock).toContain("deleteHiddenEngagementPendingPost");
  });

  it("drops pending for soft-refresh head ids", () => {
    expect(feed).toContain("dropHiddenEngagementPendingForIds");
    expect(feed).toContain("backendIdsInHead");
  });

  it("clears pending on unmount", () => {
    expect(feed).toContain(
      "clearHiddenEngagementPending(hiddenEngagementPendingRef.current)"
    );
  });

  it("Realtime snapshot flush uses lastEmitted ordering (no new channel)", () => {
    expect(realtime).toContain("canEmitSnapshot");
    expect(realtime).toContain("markSnapshotEmitted");
    expect(realtime).toContain("clearSnapshotGenState(snapshotGenState)");
    expect(realtime).toContain('CHANNEL_NAME = "post-engagement-sync"');
    expect(realtime.match(/supabase\.channel\(/g)?.length ?? 0).toBe(1);
  });

  it("does not add full-feed refresh on visibility restore", () => {
    const flushAt = feed.indexOf("after-hidden-engagement-flush");
    expect(flushAt).toBeGreaterThan(-1);
    const nearby = feed.slice(flushAt - 400, flushAt + 400);
    expect(nearby).not.toContain("loadItems(0");
  });
});
