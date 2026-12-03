/**
 * M1-0 — focus/visibility newest-page reconcile contracts in DirectMessagePage.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("DirectMessagePage focus newest-page reconcile (M1-0)", () => {
  const src = read("src/pages/messages/DirectMessagePage.tsx");
  const focusStart = src.indexOf(
    "// Mounted focus/reconnect: merge newest page"
  );
  const focusEnd = src.indexOf(
    "useEffect(() => {\n    return () => {\n      if (markReadTimerRef.current)"
  );
  const focus = src.slice(focusStart, focusEnd > focusStart ? focusEnd : undefined);

  it("does not skip reconcile based on Realtime SUBSCRIBED / isThreadRealtimeHealthy", () => {
    expect(src).not.toContain("isThreadRealtimeHealthy");
    expect(focus).not.toContain("isDmMessagesFresh(cached)");
    expect(focus).toContain("shouldSkipFocusNewestReconcile");
    expect(focus).toContain("newestListSyncOkRef");
  });

  it("forces when inbox tip is ahead of the open thread", () => {
    expect(focus).toContain("inboxTipIsNewerThanThread");
    expect(focus).toContain("subscribeConversationPreviewPatches");
    expect(focus).toContain("void reconcile({ force: true })");
  });

  it("marks listMessages failure as syncOk false and keeps painted messages", () => {
    expect(focus).toContain("newestListSyncOkRef.current = false");
    expect(src).toContain(
      "do not advance read on failed newest-page fetch"
    );
    // Open + focus both set syncOk false on error.
    const syncFailMarks =
      src.match(/newestListSyncOkRef\.current = false/g) ?? [];
    expect(syncFailMarks.length).toBeGreaterThanOrEqual(3);
  });

  it("marks successful newest list as syncOk and records timestamp", () => {
    expect(src).toContain("newestListSyncOkRef.current = true");
    expect(src).toContain(
      "lastSuccessfulNewestListAtRef.current = Date.now()"
    );
  });

  it("coalesces overlapping force requests and drops stale generations", () => {
    expect(focus).toContain("pendingForceReconcileRef");
    expect(focus).toContain("focusMergeGenerationRef");
    expect(focus).toContain(
      "generation !== focusMergeGenerationRef.current"
    );
  });

  it("visibility return uses the same skip gate (no blind force refetch)", () => {
    expect(focus).toContain(
      "Same gate as focus — tip/syncOk decide; avoid refetch when already current"
    );
    // Focus + visibility + M8.2A post-open all call reconcile({ force: false }).
    const softCalls =
      focus.match(/void reconcile\(\{ force: false \}\)/g) ?? [];
    expect(softCalls.length).toBeGreaterThanOrEqual(3);
  });

  it("preserves older pagination cursors on newest merge", () => {
    expect(focus).toContain(
      "Keep hasMoreOlder / olderCursor from current session"
    );
    expect(focus).toContain("mergeNewestPage(prev, newestChronological)");
  });

  it("M8.2A/M8.2B: arms one soft post-open reconcile without requiring focus", () => {
    expect(focus).toContain("M8.2A / M8.2B");
    expect(focus).toContain("post-open reconcile");
    const postOpenAt = focus.indexOf("M8.2A / M8.2B");
    expect(postOpenAt).toBeGreaterThan(-1);
    const afterComment = focus.slice(postOpenAt, postOpenAt + 520);
    expect(afterComment).toContain("void reconcile({ force: false })");
    expect(focus).toContain("focusMergeGenerationRef.current += 1");
  });

  it("M8.2A: pin-window early return remains before newest merge", () => {
    expect(focus).toContain("pinWindowModeRef.current");
    expect(focus).toContain(
      "do not merge newest page into a disjoint pin window view"
    );
  });

  it("M8.2B: bounds failed-open soft recovery and keeps Retry force path", () => {
    expect(focus).toContain("shouldSkipSoftNewestAfterFailedOpenRecovery");
    expect(focus).toContain("failedOpenNewestNeedsRecoveryRef");
    expect(focus).toContain("openNewestAutoRecoveryDoneRef");
    expect(src).toContain("decideFailedInitialListHandling");
    expect(src).toContain("data-dm-newest-refresh-retry");
    expect(src).toContain("setNewestRefreshError");
  });
});

describe("MessagesInboxPage tips open thread (M1-0)", () => {
  const inbox = read("src/pages/messages/MessagesInboxPage.tsx");

  it("emits conversation preview when inbox realtime advances last_message_at", () => {
    expect(inbox).toContain("emitConversationPreviewPatch");
    expect(inbox).toContain(
      "surface tip to an open thread"
    );
  });
});
