/**
 * M8.2C — Back to latest restores snapshot then soft-reconciles newest.
 * Behavior-level lifecycle (no React mount).
 */
import { describe, expect, it } from "vitest";
import type { MessageRow } from "../../api/services/messaging";
import { mergeNewestPage, tipFromMessages } from "../dmMessageMerge";
import {
  inboxTipIsNewerThanThread,
  shouldSkipFocusNewestReconcile,
  threadTipCreatedAtFromMessages,
} from "../dmThreadReconcile";

function msg(
  partial: Partial<MessageRow> & Pick<MessageRow, "id" | "created_at">
): MessageRow {
  return {
    conversation_id: "conv-g",
    sender_user_id: "peer",
    body: partial.body ?? partial.id,
    client_message_id: partial.client_message_id ?? `client-${partial.id}`,
    message_kind: "text",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
    ...partial,
  };
}

type Snapshot = {
  messages: MessageRow[];
  hasMoreOlder: boolean;
  olderCursor: { created_at: string; id: string } | null;
};

type Timeline = {
  pinWindow: boolean;
  messages: MessageRow[];
  hasMoreOlder: boolean;
  olderCursor: Snapshot["olderCursor"];
  snapshot: Snapshot | null;
  syncOk: boolean;
  lastSuccessfulFetchAt: number;
  cacheMessages: MessageRow[] | null;
  fetchCount: number;
  focusGeneration: number;
  loadOlderGeneration: number;
};

function decideSoftNewestFetch(input: {
  force: boolean;
  pinWindow: boolean;
  messages: MessageRow[];
  syncOk: boolean;
  lastSuccessfulFetchAt: number;
  inboxLastMessageAt: string | null;
  now: number;
  freshMs: number;
}): { shouldFetch: boolean; reason: string } {
  if (input.pinWindow) {
    return { shouldFetch: false, reason: "pin_window" };
  }
  const threadTipCreatedAt = threadTipCreatedAtFromMessages(input.messages);
  const tipAhead = inboxTipIsNewerThanThread({
    inboxLastMessageAt: input.inboxLastMessageAt,
    threadTipCreatedAt,
  });
  if (
    shouldSkipFocusNewestReconcile({
      force: input.force,
      syncOk: input.syncOk,
      lastSuccessfulFetchAt: input.lastSuccessfulFetchAt,
      now: input.now,
      freshMs: input.freshMs,
      inboxLastMessageAt: input.inboxLastMessageAt,
      threadTipCreatedAt,
    })
  ) {
    return { shouldFetch: false, reason: "already_synced" };
  }
  return {
    shouldFetch: true,
    reason: tipAhead ? "tip_ahead" : "sync_or_stale",
  };
}

/** Mirrors restoreLatestFromPinWindow eager exit + soft reconcile. */
function backToLatest(
  state: Timeline,
  opts?: {
    inboxLastMessageAt?: string | null;
    newestPage?: MessageRow[] | null;
    now?: number;
  }
): Timeline {
  const inboxLastMessageAt = opts?.inboxLastMessageAt ?? null;
  const now = opts?.now ?? 2_000;
  const freshMs = 60_000;

  let next: Timeline = {
    ...state,
    focusGeneration: state.focusGeneration, // restore does not bump focus gen
    loadOlderGeneration: state.loadOlderGeneration + 1,
    pinWindow: false,
    snapshot: null,
  };

  if (state.snapshot) {
    next = {
      ...next,
      messages: state.snapshot.messages,
      hasMoreOlder: state.snapshot.hasMoreOlder,
      olderCursor: state.snapshot.olderCursor,
    };
  }

  const decision = decideSoftNewestFetch({
    force: false,
    pinWindow: next.pinWindow,
    messages: next.messages,
    syncOk: next.syncOk,
    lastSuccessfulFetchAt: next.lastSuccessfulFetchAt,
    inboxLastMessageAt,
    now,
    freshMs,
  });

  if (!decision.shouldFetch) {
    return next;
  }

  const startedGen = next.focusGeneration + 1;
  next = {
    ...next,
    focusGeneration: startedGen,
    fetchCount: next.fetchCount + 1,
  };

  // Simulate ownership loss (chat switch / new pin jump / unmount).
  if (opts && "abandonGeneration" in (opts as object)) {
    return next;
  }

  const page = opts?.newestPage;
  if (!page) {
    // Failure: keep restored snapshot, sync incomplete.
    return { ...next, syncOk: false };
  }

  const merged = mergeNewestPage(next.messages, page);
  return {
    ...next,
    messages: merged,
    syncOk: true,
    lastSuccessfulFetchAt: now,
    cacheMessages: merged,
  };
}

function enterPinWindow(state: Timeline, historical: MessageRow[]): Timeline {
  const snapshot: Snapshot | null = state.pinWindow
    ? state.snapshot
    : {
        messages: [...state.messages],
        hasMoreOlder: state.hasMoreOlder,
        olderCursor: state.olderCursor,
      };
  return {
    ...state,
    focusGeneration: state.focusGeneration + 1, // invalidate in-flight newest merge
    pinWindow: true,
    snapshot,
    messages: historical,
    hasMoreOlder: false,
    olderCursor: null,
    // Pin window never written to cache.
    cacheMessages: state.cacheMessages,
  };
}

describe("M8.2C Back to latest newest reconciliation", () => {
  const latest = [
    msg({ id: "a", created_at: "2026-01-01T00:01:00.000Z" }),
    msg({ id: "b", created_at: "2026-01-01T00:02:00.000Z" }),
  ];
  const historical = [
    msg({ id: "old", created_at: "2025-12-01T00:00:00.000Z" }),
  ];
  const tipX = msg({
    id: "x",
    created_at: "2026-01-01T00:05:00.000Z",
    body: "missed",
  });

  const baseLatest = (): Timeline => ({
    pinWindow: false,
    messages: latest,
    hasMoreOlder: true,
    olderCursor: { created_at: "2026-01-01T00:01:00.000Z", id: "a" },
    snapshot: null,
    syncOk: true,
    lastSuccessfulFetchAt: 1_000,
    cacheMessages: latest,
    fetchCount: 0,
    focusGeneration: 1,
    loadOlderGeneration: 1,
  });

  it("1) Back to latest with no new messages skips fetch", () => {
    let s = enterPinWindow(baseLatest(), historical);
    s = backToLatest(s, {
      inboxLastMessageAt: "2026-01-01T00:02:00.000Z",
      newestPage: [...latest, tipX],
      now: 1_050,
    });
    expect(s.pinWindow).toBe(false);
    expect(s.messages.map((m) => m.id)).toEqual(["a", "b"]);
    expect(s.fetchCount).toBe(0);
    expect(s.hasMoreOlder).toBe(true);
    expect(s.olderCursor?.id).toBe("a");
  });

  it("2–3) inbox tip ahead / missed INSERT while historical → fetch + merge", () => {
    let s = enterPinWindow(baseLatest(), historical);
    // Snapshot stayed at a,b while inbox advanced to x (missed or snapshot-only path).
    expect(s.snapshot?.messages.map((m) => m.id)).toEqual(["a", "b"]);
    s = backToLatest(s, {
      inboxLastMessageAt: tipX.created_at,
      newestPage: [...latest, tipX],
      now: 2_000,
    });
    expect(s.fetchCount).toBe(1);
    expect(s.messages.map((m) => m.id)).toEqual(["a", "b", "x"]);
    expect(tipFromMessages(s.messages)?.id).toBe("x");
    expect(s.cacheMessages?.map((m) => m.id)).toEqual(["a", "b", "x"]);
  });

  it("4) Realtime INSERT already in snapshot → tip covered, no fetch", () => {
    let s = baseLatest();
    const withTip = [...latest, tipX];
    s = {
      ...s,
      messages: withTip,
      cacheMessages: withTip,
    };
    s = enterPinWindow(s, historical);
    // While anchored, INSERT was appended onto snapshot only.
    expect(s.snapshot).not.toBeNull();
    s.snapshot = {
      ...s.snapshot!,
      messages: withTip,
    };
    s = backToLatest(s, {
      inboxLastMessageAt: tipX.created_at,
      newestPage: withTip,
      now: 1_100,
    });
    expect(s.fetchCount).toBe(0);
    expect(s.messages.map((m) => m.id)).toEqual(["a", "b", "x"]);
  });

  it("5) INSERT during restoration merges via mergeNewestPage without dupes", () => {
    const restored = [...latest, tipX];
    const page = [...latest, tipX];
    const merged = mergeNewestPage(restored, page);
    expect(merged.filter((m) => m.id === "x")).toHaveLength(1);
  });

  it("6) rapid repeated Back to latest is idempotent on empty snapshot", () => {
    let s = enterPinWindow(baseLatest(), historical);
    s = backToLatest(s, {
      inboxLastMessageAt: "2026-01-01T00:02:00.000Z",
      now: 1_050,
    });
    const afterFirst = s;
    s = backToLatest(s, {
      inboxLastMessageAt: "2026-01-01T00:02:00.000Z",
      now: 1_060,
    });
    expect(s.messages).toEqual(afterFirst.messages);
    expect(s.fetchCount).toBe(0);
  });

  it("7–9) chat switch / unmount / new pin jump invalidates in-flight gen", () => {
    let s = enterPinWindow(baseLatest(), historical);
    // Start reconcile ownership.
    const startedGen = s.focusGeneration + 1;
    // New pin jump bumps focus generation (DirectMessagePage).
    s = enterPinWindow(
      { ...s, pinWindow: false, focusGeneration: startedGen },
      historical
    );
    expect(s.focusGeneration).toBe(startedGen + 1);
    expect(s.focusGeneration !== startedGen).toBe(true);
  });

  it("10) Load Older gen bumps on Back to latest so stale pages discard", () => {
    let s = enterPinWindow(baseLatest(), historical);
    const before = s.loadOlderGeneration;
    s = backToLatest(s, {
      inboxLastMessageAt: "2026-01-01T00:02:00.000Z",
      now: 1_050,
    });
    expect(s.loadOlderGeneration).toBe(before + 1);
  });

  it("11) reconcile failure preserves restored snapshot", () => {
    let s = enterPinWindow(baseLatest(), historical);
    s = backToLatest(s, {
      inboxLastMessageAt: tipX.created_at,
      newestPage: null,
      now: 2_000,
    });
    expect(s.messages.map((m) => m.id)).toEqual(["a", "b"]);
    expect(s.pinWindow).toBe(false);
    expect(s.syncOk).toBe(false);
    expect(s.hasMoreOlder).toBe(true);
  });

  it("12) cache remains latest-only (pin window never written)", () => {
    let s = baseLatest();
    const cacheBefore = s.cacheMessages;
    s = enterPinWindow(s, historical);
    expect(s.cacheMessages).toBe(cacheBefore);
    expect(s.messages).toEqual(historical);
  });

  it("13) older cursor restored from snapshot", () => {
    let s = enterPinWindow(baseLatest(), historical);
    expect(s.olderCursor).toBeNull();
    s = backToLatest(s, {
      inboxLastMessageAt: "2026-01-01T00:02:00.000Z",
      now: 1_050,
    });
    expect(s.olderCursor?.id).toBe("a");
    expect(s.hasMoreOlder).toBe(true);
  });

  it("14) M8.2A synced soft path still skips when tip covered", () => {
    expect(
      decideSoftNewestFetch({
        force: false,
        pinWindow: false,
        messages: latest,
        syncOk: true,
        lastSuccessfulFetchAt: 1_000,
        inboxLastMessageAt: "2026-01-01T00:02:00.000Z",
        now: 1_050,
        freshMs: 60_000,
      })
    ).toEqual({ shouldFetch: false, reason: "already_synced" });
  });

  it("does not fetch into an active historical window", () => {
    expect(
      decideSoftNewestFetch({
        force: false,
        pinWindow: true,
        messages: historical,
        syncOk: true,
        lastSuccessfulFetchAt: 1_000,
        inboxLastMessageAt: tipX.created_at,
        now: 2_000,
        freshMs: 60_000,
      })
    ).toEqual({ shouldFetch: false, reason: "pin_window" });
  });
});

describe("M8.2C DirectMessagePage wiring", () => {
  it("restoreLatestFromPinWindow triggers soft reconcile after eager exit", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const page = readFileSync(
      join(process.cwd(), "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );
    const start = page.indexOf("const restoreLatestFromPinWindow");
    const end = page.indexOf("const messagesRef", start);
    const body = page.slice(start, end > start ? end : start + 1800);
    expect(body).toContain("M8.2C");
    expect(body).toContain("pinWindowModeRef.current = null");
    expect(body).toContain("messagesRef.current = snap.messages");
    expect(body).toContain("loadOlderGenRef.current += 1");
    expect(body).toContain('reconcileNewestRef.current?.({ force: false })');
    expect(page).toContain("focusMergeGenerationRef.current += 1");
  });
});
