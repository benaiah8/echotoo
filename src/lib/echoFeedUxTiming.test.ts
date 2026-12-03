/**
 * @vitest-environment jsdom
 * Phase 3A: UX timing helpers (append / skeleton / status light).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __resetEchoFeedDebugForTests,
  __setEchoFeedDebugDevForTests,
  echoDebugClearPageAppendPending,
  echoDebugNoteFooterSkeleton,
  echoDebugNotePageAppendCommit,
  echoDebugNotePageAppendPending,
  getEchoFeedDebugStatusLight,
  installEchoFeedDebug,
} from "./echoFeedDebug";

describe("echoFeedUxTiming (Phase 3A)", () => {
  beforeEach(() => {
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(true);
    installEchoFeedDebug();
  });
  afterEach(() => {
    __resetEchoFeedDebugForTests();
  });

  it("1. page append pending → commit emits once with acceptToCommitMs", () => {
    echoDebugNotePageAppendPending("pf-1", {
      delivered: 15,
      loadGeneration: 3,
      offset: 15,
      prevItemsLength: 15,
    });
    expect(
      echoDebugNotePageAppendCommit("pf-1", {
        itemsLength: 30,
        loadGeneration: 3,
      })
    ).toBe(true);
    // Second commit without pending is ignored.
    expect(
      echoDebugNotePageAppendCommit("pf-1", {
        itemsLength: 45,
        loadGeneration: 3,
      })
    ).toBe(false);
    const events = window.__echoDebug!.events(20);
    const commit = events.find((e) => e.type === "page_append_commit");
    expect(commit?.detail).toEqual(
      expect.objectContaining({
        appendedCount: 15,
        mountedRows: 30,
        delivered: 15,
      })
    );
    expect(typeof commit?.detail?.acceptToCommitMs).toBe("number");
  });

  it("2. generation mismatch discards pending append", () => {
    echoDebugNotePageAppendPending("pf-1", {
      delivered: 15,
      loadGeneration: 2,
      offset: 0,
      prevItemsLength: 0,
    });
    echoDebugClearPageAppendPending("pf-1");
    expect(
      echoDebugNotePageAppendCommit("pf-1", {
        itemsLength: 15,
        loadGeneration: 2,
      })
    ).toBe(false);
  });

  it("3. footer skeleton shown/hidden records visibleMs", () => {
    echoDebugNoteFooterSkeleton("pf-1", true);
    echoDebugNoteFooterSkeleton("pf-1", true); // idempotent
    echoDebugNoteFooterSkeleton("pf-1", false);
    const events = window.__echoDebug!.events(20);
    const shown = events.filter(
      (e) => e.type === "footer_skeleton" && e.detail?.phase === "shown"
    );
    const hidden = events.find(
      (e) => e.type === "footer_skeleton" && e.detail?.phase === "hidden"
    );
    expect(shown).toHaveLength(1);
    expect(typeof hidden?.detail?.visibleMs).toBe("number");
  });

  it("4. status light does not require full bundle and stays defined", () => {
    const light = getEchoFeedDebugStatusLight();
    expect(light).toHaveProperty("status");
    expect(light).toHaveProperty("incidentCount");
    expect(typeof light.incidentCount).toBe("number");
  });
});
