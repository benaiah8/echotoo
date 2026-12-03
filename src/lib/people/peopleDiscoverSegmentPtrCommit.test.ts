import { describe, expect, it, vi } from "vitest";
import { runPeopleDiscoverSegmentPtrCommit } from "./peopleDiscoverSegmentPtrCommit";

describe("runPeopleDiscoverSegmentPtrCommit", () => {
  it("Combined-style success: resets chrome then settles after refresh", async () => {
    const order: string[] = [];
    let resolveRefresh!: () => void;
    const refreshDone = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });

    const commit = runPeopleDiscoverSegmentPtrCommit({
      clearScroll: () => order.push("clear"),
      bumpScrollResetKey: () => order.push("bump"),
      scrollToTop: () => order.push("top"),
      runRefresh: async () => {
        order.push("refresh-start");
        await refreshDone;
        order.push("refresh-end");
      },
    });

    expect(order).toEqual(["clear", "bump", "top", "refresh-start"]);
    resolveRefresh();
    await expect(commit).resolves.toBeUndefined();
    expect(order).toEqual([
      "clear",
      "bump",
      "top",
      "refresh-start",
      "refresh-end",
    ]);
  });

  it("Today-style success: awaits the registered refresh runner", async () => {
    const refresh = vi.fn(async () => {
      await Promise.resolve();
    });
    await runPeopleDiscoverSegmentPtrCommit({
      clearScroll: () => {},
      bumpScrollResetKey: () => {},
      scrollToTop: () => {},
      runRefresh: () => refresh(),
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("request failure still settles so PTR can release", async () => {
    await expect(
      runPeopleDiscoverSegmentPtrCommit({
        clearScroll: () => {},
        bumpScrollResetKey: () => {},
        scrollToTop: () => {},
        runRefresh: async () => {
          throw new Error("candidate_failed");
        },
      })
    ).resolves.toBeUndefined();
  });

  it("obsolete refresh (rapid filter / gen bump) settles without applying wait hang", async () => {
    let generation = 1;
    const commit = runPeopleDiscoverSegmentPtrCommit({
      clearScroll: () => {},
      bumpScrollResetKey: () => {},
      scrollToTop: () => {},
      runRefresh: async () => {
        const mine = generation;
        await Promise.resolve();
        generation += 1; // filter / navigation bumped identity
        if (mine !== generation) return; // stale: skip apply
      },
    });
    await expect(commit).resolves.toBeUndefined();
    expect(generation).toBe(2);
  });

  it("navigation away mid-refresh: commit still settles when refresh resolves", async () => {
    let active = true;
    let resolveRefresh!: () => void;
    const refreshDone = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });

    const commit = runPeopleDiscoverSegmentPtrCommit({
      clearScroll: () => {},
      bumpScrollResetKey: () => {},
      scrollToTop: () => {},
      runRefresh: async () => {
        await refreshDone;
        if (!active) return;
      },
    });

    active = false; // leave People / switch segment
    resolveRefresh();
    await expect(commit).resolves.toBeUndefined();
  });
});
