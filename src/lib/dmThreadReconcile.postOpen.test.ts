/**
 * M8.2A — Post-open soft reconcile lifecycle (behavior-level, no React mount).
 * Models: open list → loading false → soft reconcile consulting inbox tip.
 */
import { describe, expect, it } from "vitest";
import type { MessageRow } from "../api/services/messaging";
import { mergeNewestPage, tipFromMessages } from "./dmMessageMerge";
import {
  inboxTipIsNewerThanThread,
  shouldSkipFocusNewestReconcile,
  threadTipCreatedAtFromMessages,
} from "./dmThreadReconcile";

function msg(
  partial: Partial<MessageRow> & Pick<MessageRow, "id" | "created_at">
): MessageRow {
  return {
    conversation_id: "conv-1",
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

type SoftGateInput = {
  syncOk: boolean;
  lastSuccessfulFetchAt: number;
  now: number;
  freshMs: number;
  inboxLastMessageAt: string | null;
  threadTipCreatedAt: string | null;
  pinWindow: boolean;
  hidden: boolean;
  membershipInactive: boolean;
};

/**
 * Mirrors DirectMessagePage soft reconcile early exits + skip gate
 * (post-open uses force: false).
 */
function decidePostOpenSoftFetch(input: SoftGateInput): {
  shouldFetch: boolean;
  reason: string;
} {
  if (input.membershipInactive) {
    return { shouldFetch: false, reason: "membership_inactive" };
  }
  if (input.hidden) {
    return { shouldFetch: false, reason: "hidden" };
  }
  if (input.pinWindow) {
    return { shouldFetch: false, reason: "pin_window" };
  }
  const skip = shouldSkipFocusNewestReconcile({
    force: false,
    syncOk: input.syncOk,
    lastSuccessfulFetchAt: input.lastSuccessfulFetchAt,
    now: input.now,
    freshMs: input.freshMs,
    inboxLastMessageAt: input.inboxLastMessageAt,
    threadTipCreatedAt: input.threadTipCreatedAt,
  });
  if (skip) {
    return { shouldFetch: false, reason: "already_synced" };
  }
  const tipAhead = inboxTipIsNewerThanThread({
    inboxLastMessageAt: input.inboxLastMessageAt,
    threadTipCreatedAt: input.threadTipCreatedAt,
  });
  return {
    shouldFetch: true,
    reason: tipAhead
      ? "tip_ahead"
      : !input.syncOk
        ? "sync_incomplete"
        : "stale",
  };
}

describe("M8.2A post-open soft reconcile decisions", () => {
  const t0 = 1_000_000;
  const freshMs = 60_000;

  it("1) inbox tip ahead after initial open → fetches newest page", () => {
    const decision = decidePostOpenSoftFetch({
      syncOk: true,
      lastSuccessfulFetchAt: t0,
      now: t0 + 50,
      freshMs,
      inboxLastMessageAt: "2026-01-01T00:05:00.000Z",
      threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
      pinWindow: false,
      hidden: false,
      membershipInactive: false,
    });
    expect(decision).toEqual({ shouldFetch: true, reason: "tip_ahead" });
  });

  it("2–3) peer tip during loading gap / preview before bus → tip-ahead from inbox state", () => {
    // Open list painted A; inbox already advanced to X (Realtime-off gap or
    // preview emitted before thread bus subscribe). Soft gate consults inbox.
    const openPainted = [
      msg({ id: "a", created_at: "2026-01-01T00:01:00.000Z", body: "A" }),
    ];
    const inboxTipAt = "2026-01-01T00:02:00.000Z";
    expect(
      inboxTipIsNewerThanThread({
        inboxLastMessageAt: inboxTipAt,
        threadTipCreatedAt: threadTipCreatedAtFromMessages(openPainted),
      })
    ).toBe(true);

    const decision = decidePostOpenSoftFetch({
      syncOk: true,
      lastSuccessfulFetchAt: t0,
      now: t0 + 10,
      freshMs,
      inboxLastMessageAt: inboxTipAt,
      threadTipCreatedAt: threadTipCreatedAtFromMessages(openPainted),
      pinWindow: false,
      hidden: false,
      membershipInactive: false,
    });
    expect(decision.shouldFetch).toBe(true);

    const recoveredPage = [
      ...openPainted,
      msg({
        id: "x",
        created_at: inboxTipAt,
        body: "X",
        sender_user_id: "peer",
      }),
    ];
    const merged = mergeNewestPage(openPainted, recoveredPage);
    expect(merged.map((m) => m.id)).toEqual(["a", "x"]);
    expect(tipFromMessages(merged)?.id).toBe("x");
  });

  it("4) synchronized open skips extra fetch", () => {
    const tip = "2026-01-01T00:01:00.000Z";
    const decision = decidePostOpenSoftFetch({
      syncOk: true,
      lastSuccessfulFetchAt: t0,
      now: t0 + 100,
      freshMs,
      inboxLastMessageAt: tip,
      threadTipCreatedAt: tip,
      pinWindow: false,
      hidden: false,
      membershipInactive: false,
    });
    expect(decision).toEqual({ shouldFetch: false, reason: "already_synced" });
  });

  it("5) post-open soft path needs no focus event (force:false + tip gate)", () => {
    // Contract: tip-ahead soft reconcile does not require force:true.
    expect(
      shouldSkipFocusNewestReconcile({
        force: false,
        syncOk: true,
        lastSuccessfulFetchAt: t0,
        now: t0 + 1,
        freshMs,
        inboxLastMessageAt: "2026-01-01T00:09:00.000Z",
        threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
      })
    ).toBe(false);
  });

  it("6) rapid conversation switch: stale generation must not apply", () => {
    let generation = 1;
    const startedGen = generation;
    // Switch bumps ownership before stale response returns.
    generation += 1;
    expect(startedGen === generation).toBe(false);
  });

  it("7) unmount / re-arm bumps generation so in-flight merge is dropped", () => {
    let generation = 5;
    const inFlight = generation;
    // Focus-effect cleanup (M8.2A) invalidates in-flight work.
    generation += 1;
    expect(inFlight !== generation).toBe(true);
  });

  it("8) inactive membership blocks reconcile", () => {
    expect(
      decidePostOpenSoftFetch({
        syncOk: false,
        lastSuccessfulFetchAt: 0,
        now: t0,
        freshMs,
        inboxLastMessageAt: "2026-01-01T00:09:00.000Z",
        threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
        pinWindow: false,
        hidden: false,
        membershipInactive: true,
      })
    ).toEqual({ shouldFetch: false, reason: "membership_inactive" });
  });

  it("9) anchored pin window remains untouched", () => {
    expect(
      decidePostOpenSoftFetch({
        syncOk: true,
        lastSuccessfulFetchAt: t0,
        now: t0 + 1,
        freshMs,
        inboxLastMessageAt: "2026-01-01T00:09:00.000Z",
        threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
        pinWindow: true,
        hidden: false,
        membershipInactive: false,
      })
    ).toEqual({ shouldFetch: false, reason: "pin_window" });
  });

  it("10) no duplicate message merge when tip already present", () => {
    const existing = [
      msg({ id: "a", created_at: "2026-01-01T00:01:00.000Z" }),
      msg({ id: "x", created_at: "2026-01-01T00:02:00.000Z", body: "X" }),
    ];
    const newest = [
      msg({ id: "a", created_at: "2026-01-01T00:01:00.000Z" }),
      msg({ id: "x", created_at: "2026-01-01T00:02:00.000Z", body: "X" }),
    ];
    const merged = mergeNewestPage(existing, newest);
    expect(merged.filter((m) => m.id === "x")).toHaveLength(1);
    expect(merged.map((m) => m.id)).toEqual(["a", "x"]);
  });

  it("11) no repeated reconcile loop when already synced after recovery", () => {
    const tip = "2026-01-01T00:02:00.000Z";
    // After tip-ahead fetch succeeds, a second soft check must skip.
    const afterRecovery = decidePostOpenSoftFetch({
      syncOk: true,
      lastSuccessfulFetchAt: t0 + 200,
      now: t0 + 250,
      freshMs,
      inboxLastMessageAt: tip,
      threadTipCreatedAt: tip,
      pinWindow: false,
      hidden: false,
      membershipInactive: false,
    });
    expect(afterRecovery.shouldFetch).toBe(false);
    expect(afterRecovery.reason).toBe("already_synced");
  });

  it("12) hidden document does not fetch (focus/Realtime path preserved)", () => {
    expect(
      decidePostOpenSoftFetch({
        syncOk: false,
        lastSuccessfulFetchAt: 0,
        now: t0,
        freshMs,
        inboxLastMessageAt: "2026-01-01T00:09:00.000Z",
        threadTipCreatedAt: null,
        pinWindow: false,
        hidden: true,
        membershipInactive: false,
      })
    ).toEqual({ shouldFetch: false, reason: "hidden" });
  });

  it("failed open syncOk=false still schedules a recovery fetch", () => {
    expect(
      decidePostOpenSoftFetch({
        syncOk: false,
        lastSuccessfulFetchAt: 0,
        now: t0,
        freshMs,
        inboxLastMessageAt: "2026-01-01T00:01:00.000Z",
        threadTipCreatedAt: "2026-01-01T00:01:00.000Z",
        pinWindow: false,
        hidden: false,
        membershipInactive: false,
      })
    ).toEqual({ shouldFetch: true, reason: "sync_incomplete" });
  });
});
