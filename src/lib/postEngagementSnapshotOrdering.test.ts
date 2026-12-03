import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  beginSnapshotFetch,
  canEmitSnapshot,
  clearSnapshotGenState,
  createSnapshotGenState,
  markSnapshotEmitted,
} from "./postEngagementSnapshotOrdering";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("postEngagementSnapshotOrdering", () => {
  it("1. gen1 succeeds after gen2 starts but fails: gen1 may emit", () => {
    const state = createSnapshotGenState();
    const gen1 = beginSnapshotFetch(state, "p");
    const gen2 = beginSnapshotFetch(state, "p");
    expect(gen1).toBe(1);
    expect(gen2).toBe(2);

    // gen2 fails / null — must not mark emitted
    expect(canEmitSnapshot(state, "p", gen2, false)).toBe(false);

    // gen1 success still eligible
    expect(canEmitSnapshot(state, "p", gen1, true)).toBe(true);
    markSnapshotEmitted(state, "p", gen1);
    expect(state.lastEmitted.get("p")).toBe(1);
  });

  it("2. gen2 succeeds before gen1: gen1 cannot overwrite", () => {
    const state = createSnapshotGenState();
    const gen1 = beginSnapshotFetch(state, "p");
    const gen2 = beginSnapshotFetch(state, "p");

    expect(canEmitSnapshot(state, "p", gen2, true)).toBe(true);
    markSnapshotEmitted(state, "p", gen2);

    expect(canEmitSnapshot(state, "p", gen1, true)).toBe(false);
  });

  it("3. gen1 succeeds first, then gen2 succeeds: gen2 replaces", () => {
    const state = createSnapshotGenState();
    const gen1 = beginSnapshotFetch(state, "p");
    expect(canEmitSnapshot(state, "p", gen1, true)).toBe(true);
    markSnapshotEmitted(state, "p", gen1);

    const gen2 = beginSnapshotFetch(state, "p");
    expect(canEmitSnapshot(state, "p", gen2, true)).toBe(true);
    markSnapshotEmitted(state, "p", gen2);
    expect(state.lastEmitted.get("p")).toBe(2);
  });

  it("4. failed or null snapshots never emit", () => {
    const state = createSnapshotGenState();
    const gen = beginSnapshotFetch(state, "p");
    expect(canEmitSnapshot(state, "p", gen, false)).toBe(false);
    expect(state.lastEmitted.has("p")).toBe(false);
  });

  it("5. clear on stop / viewer lifecycle resets gens (no cross-lifecycle leak)", () => {
    const state = createSnapshotGenState();
    const gen1 = beginSnapshotFetch(state, "p");
    markSnapshotEmitted(state, "p", gen1);
    clearSnapshotGenState(state);

    expect(state.latestStarted.size).toBe(0);
    expect(state.lastEmitted.size).toBe(0);

    const genAfterRestart = beginSnapshotFetch(state, "p");
    expect(genAfterRestart).toBe(1);
    expect(canEmitSnapshot(state, "p", genAfterRestart, true)).toBe(true);
  });

  it("6. stop/restart does not reuse stale lastEmitted across clear", () => {
    const state = createSnapshotGenState();
    beginSnapshotFetch(state, "a");
    markSnapshotEmitted(state, "a", 1);
    clearSnapshotGenState(state);
    const g = beginSnapshotFetch(state, "a");
    // After clear, gen 1 is fresh for a new subscription lifecycle
    expect(g).toBe(1);
    expect(canEmitSnapshot(state, "a", g, true)).toBe(true);
  });
});

describe("postEngagementRealtime + ProgressiveFeed wiring (source)", () => {
  const realtime = read("lib/postEngagementRealtime.ts");
  const feed = read("components/ProgressiveFeed.tsx");
  const hiddenTests = read("lib/hiddenFeedEngagementPatches.test.ts");

  it("uses lastEmitted emit rule and clears gen state on stop", () => {
    expect(realtime).toContain("beginSnapshotFetch");
    expect(realtime).toContain("canEmitSnapshot");
    expect(realtime).toContain("markSnapshotEmitted");
    expect(realtime).toContain("clearSnapshotGenState(snapshotGenState)");
    expect(realtime).toContain("activeViewerId !== viewerId");
    expect(realtime).not.toContain("snapshotFetchGen.get(postId) !== gen");
    expect(realtime).toContain("DEBOUNCE_MS = 350");
    expect(realtime.match(/supabase\.channel\(/g)?.length ?? 0).toBe(1);
  });

  it("7. initial hidden ProgressiveFeed seeds isVisibleRef from prop", () => {
    expect(feed).toContain("const isVisibleRef = useRef(isVisible ?? true)");
    expect(feed).not.toMatch(/const isVisibleRef = useRef\(true\);/);
  });

  it("8. hidden-feed coalescing/flush contracts remain", () => {
    expect(feed).toContain("enqueueHiddenEngagementPatch");
    expect(feed).toContain("flushHiddenEngagementPatchesToItems");
    expect(hiddenTests).toContain("coalesces hidden updates and flushes once");
  });
});
