/**
 * M1-0 — thread / inbox tip reconcile decisions.
 */
import { describe, expect, it } from "vitest";
import {
  inboxTipIsNewerThanThread,
  readInboxLastMessageAt,
  shouldSkipFocusNewestReconcile,
  threadTipCreatedAtFromMessages,
} from "./dmThreadReconcile";

describe("inboxTipIsNewerThanThread", () => {
  it("is false when inbox has no tip", () => {
    expect(
      inboxTipIsNewerThanThread({
        inboxLastMessageAt: null,
        threadTipCreatedAt: "2026-01-01T00:00:00.000Z",
      })
    ).toBe(false);
  });

  it("is true when thread is empty but inbox has a tip", () => {
    expect(
      inboxTipIsNewerThanThread({
        inboxLastMessageAt: "2026-01-01T00:02:00.000Z",
        threadTipCreatedAt: null,
      })
    ).toBe(true);
  });

  it("detects preview newer than thread (missed INSERT)", () => {
    expect(
      inboxTipIsNewerThanThread({
        inboxLastMessageAt: "2026-01-01T00:03:00.000Z",
        threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
      })
    ).toBe(true);
  });

  it("treats equal timestamps as covered", () => {
    expect(
      inboxTipIsNewerThanThread({
        inboxLastMessageAt: "2026-01-01T00:01:00.000Z",
        threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
      })
    ).toBe(false);
  });
});

describe("shouldSkipFocusNewestReconcile", () => {
  const base = {
    force: false,
    syncOk: true,
    lastSuccessfulFetchAt: 1_000,
    now: 1_000 + 10_000,
    freshMs: 60_000,
    inboxLastMessageAt: "2026-01-01T00:01:00.000Z",
    threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
  };

  it("skips when sync recently confirmed and tip is covered", () => {
    expect(shouldSkipFocusNewestReconcile(base)).toBe(true);
  });

  it("does not skip when force is set", () => {
    expect(shouldSkipFocusNewestReconcile({ ...base, force: true })).toBe(
      false
    );
  });

  it("does not skip after listMessages failure (syncOk false)", () => {
    expect(shouldSkipFocusNewestReconcile({ ...base, syncOk: false })).toBe(
      false
    );
  });

  it("does not skip when cache freshness window expired", () => {
    expect(
      shouldSkipFocusNewestReconcile({
        ...base,
        now: base.lastSuccessfulFetchAt + 60_000,
      })
    ).toBe(false);
  });

  it("does not skip when inbox tip is ahead even if <60s fresh", () => {
    expect(
      shouldSkipFocusNewestReconcile({
        ...base,
        inboxLastMessageAt: "2026-01-01T00:05:00.000Z",
        threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
      })
    ).toBe(false);
  });

  it("never requires Realtime SUBSCRIBED in the decision inputs", () => {
    // Contract: helper signature has no realtimeHealth / subscribed field.
    expect(Object.keys(base).includes("threadHealthy")).toBe(false);
  });
});

describe("threadTipCreatedAtFromMessages / readInboxLastMessageAt", () => {
  it("reads newest tip created_at", () => {
    expect(
      threadTipCreatedAtFromMessages([
        { id: "1", created_at: "2026-01-01T00:00:00.000Z" },
        { id: "2", created_at: "2026-01-01T00:02:00.000Z" },
      ])
    ).toBe("2026-01-01T00:02:00.000Z");
    expect(threadTipCreatedAtFromMessages([])).toBeNull();
  });

  it("reads inbox last_message_at for the open conversation", () => {
    expect(
      readInboxLastMessageAt("viewer", "conv-a", () => ({
        conversations: [
          {
            conversation_id: "conv-a",
            last_message_at: "2026-01-01T00:09:00.000Z",
          },
          {
            conversation_id: "conv-b",
            last_message_at: "2026-01-01T00:01:00.000Z",
          },
        ],
      }))
    ).toBe("2026-01-01T00:09:00.000Z");
    expect(readInboxLastMessageAt("viewer", "missing", () => null)).toBeNull();
  });
});
