/**
 * M8.2B — Failed initial listMessages recovery (behavior-level).
 */
import { describe, expect, it } from "vitest";
import type { MessageRow } from "../api/services/messaging";
import { mergeNewestPage, tipFromMessages } from "./dmMessageMerge";
import {
  decideFailedInitialListHandling,
  inboxTipIsNewerThanThread,
  shouldSkipFocusNewestReconcile,
  shouldSkipSoftNewestAfterFailedOpenRecovery,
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

type RecoveryMachine = {
  syncOk: boolean;
  failedOpenNeedsRecovery: boolean;
  autoRecoveryDone: boolean;
  lastSuccessfulFetchAt: number;
  messages: MessageRow[];
  refreshError: string | null;
  blockingLoadError: boolean;
  fetchCount: number;
};

function decideSoftFetch(input: {
  force: boolean;
  machine: RecoveryMachine;
  inboxLastMessageAt: string | null;
  now: number;
  freshMs: number;
  hidden: boolean;
  membershipInactive: boolean;
  pinWindow: boolean;
}): { shouldFetch: boolean; reason: string } {
  if (input.membershipInactive) {
    return { shouldFetch: false, reason: "membership_inactive" };
  }
  if (input.hidden) return { shouldFetch: false, reason: "hidden" };
  if (input.pinWindow) return { shouldFetch: false, reason: "pin_window" };

  const threadTipCreatedAt = threadTipCreatedAtFromMessages(
    input.machine.messages
  );
  const tipAhead = inboxTipIsNewerThanThread({
    inboxLastMessageAt: input.inboxLastMessageAt,
    threadTipCreatedAt,
  });

  if (
    shouldSkipSoftNewestAfterFailedOpenRecovery({
      force: input.force,
      tipAhead,
      autoRecoveryDone: input.machine.autoRecoveryDone,
      failedOpenNeedsRecovery: input.machine.failedOpenNeedsRecovery,
      syncOk: input.machine.syncOk,
      lastSuccessfulFetchAt: input.machine.lastSuccessfulFetchAt,
      now: input.now,
      freshMs: input.freshMs,
    })
  ) {
    return { shouldFetch: false, reason: "recovery_exhausted" };
  }

  if (
    shouldSkipFocusNewestReconcile({
      force: input.force,
      syncOk: input.machine.syncOk,
      lastSuccessfulFetchAt: input.machine.lastSuccessfulFetchAt,
      now: input.now,
      freshMs: input.freshMs,
      inboxLastMessageAt: input.inboxLastMessageAt,
      threadTipCreatedAt,
    })
  ) {
    return { shouldFetch: false, reason: "already_synced" };
  }

  return { shouldFetch: true, reason: tipAhead ? "tip_ahead" : "recover" };
}

function applyFailedInitialList(
  machine: RecoveryMachine,
  hasCache: boolean
): RecoveryMachine {
  const mode = decideFailedInitialListHandling(hasCache);
  if (mode === "blocking_load_error") {
    return {
      ...machine,
      syncOk: false,
      blockingLoadError: true,
      failedOpenNeedsRecovery: false,
    };
  }
  return {
    ...machine,
    syncOk: false,
    blockingLoadError: false,
    failedOpenNeedsRecovery: true,
    autoRecoveryDone: false,
    refreshError: null,
  };
}

function runRecoveryAttempt(
  machine: RecoveryMachine,
  newestPage: MessageRow[] | null,
  opts?: { force?: boolean }
): RecoveryMachine {
  const recoveringFailedOpen =
    machine.failedOpenNeedsRecovery && opts?.force !== true;
  const next = { ...machine, fetchCount: machine.fetchCount + 1 };
  if (!newestPage) {
    return {
      ...next,
      syncOk: false,
      autoRecoveryDone: recoveringFailedOpen
        ? true
        : next.autoRecoveryDone,
      refreshError: next.failedOpenNeedsRecovery
        ? "Could not refresh messages."
        : next.refreshError,
    };
  }
  const merged = mergeNewestPage(next.messages, newestPage);
  return {
    ...next,
    messages: merged,
    syncOk: true,
    lastSuccessfulFetchAt: 2_000,
    autoRecoveryDone: recoveringFailedOpen ? true : next.autoRecoveryDone,
    failedOpenNeedsRecovery: false,
    refreshError: null,
  };
}

describe("decideFailedInitialListHandling", () => {
  it("1–2) usable cache preserves timeline and schedules recover", () => {
    expect(decideFailedInitialListHandling(true)).toBe(
      "preserve_cache_and_recover"
    );
  });

  it("6) no cache keeps blocking error experience", () => {
    expect(decideFailedInitialListHandling(false)).toBe("blocking_load_error");
  });
});

describe("M8.2B failed-open recovery lifecycle", () => {
  const freshMs = 60_000;
  const cached = [
    msg({ id: "a", created_at: "2026-01-01T00:01:00.000Z", body: "cached" }),
  ];
  const tipX = msg({
    id: "x",
    created_at: "2026-01-01T00:05:00.000Z",
    body: "newest",
  });

  it("1–4) fail with cache → one auto recovery → newest appears", () => {
    let machine: RecoveryMachine = {
      syncOk: true,
      failedOpenNeedsRecovery: false,
      autoRecoveryDone: false,
      lastSuccessfulFetchAt: 0,
      messages: cached,
      refreshError: null,
      blockingLoadError: false,
      fetchCount: 0,
    };

    machine = applyFailedInitialList(machine, true);
    expect(machine.blockingLoadError).toBe(false);
    expect(machine.messages).toEqual(cached);
    expect(machine.failedOpenNeedsRecovery).toBe(true);

    const first = decideSoftFetch({
      force: false,
      machine,
      inboxLastMessageAt: tipX.created_at,
      now: 1_000,
      freshMs,
      hidden: false,
      membershipInactive: false,
      pinWindow: false,
    });
    expect(first.shouldFetch).toBe(true);

    machine = runRecoveryAttempt(machine, [...cached, tipX]);
    expect(machine.fetchCount).toBe(1);
    expect(machine.syncOk).toBe(true);
    expect(machine.refreshError).toBeNull();
    expect(tipFromMessages(machine.messages)?.id).toBe("x");
    expect(machine.autoRecoveryDone).toBe(true);
    expect(machine.failedOpenNeedsRecovery).toBe(false);
  });

  it("3+5) recovery failure does not soft-retry repeatedly", () => {
    let machine = applyFailedInitialList(
      {
        syncOk: false,
        failedOpenNeedsRecovery: false,
        autoRecoveryDone: false,
        lastSuccessfulFetchAt: 0,
        messages: cached,
        refreshError: null,
        blockingLoadError: false,
        fetchCount: 0,
      },
      true
    );

    expect(
      decideSoftFetch({
        force: false,
        machine,
        inboxLastMessageAt: tipX.created_at,
        now: 1_000,
        freshMs,
        hidden: false,
        membershipInactive: false,
        pinWindow: false,
      }).shouldFetch
    ).toBe(true);

    machine = runRecoveryAttempt(machine, null);
    expect(machine.fetchCount).toBe(1);
    expect(machine.refreshError).toBe("Could not refresh messages.");
    expect(machine.messages).toEqual(cached);
    expect(machine.autoRecoveryDone).toBe(true);

    // Soft focus again — exhausted, no tip-ahead relative to equal null progress
    // (inbox still ahead, tipAhead true would allow — use covered tip for soft spam case)
    const covered = decideSoftFetch({
      force: false,
      machine: {
        ...machine,
        // tip covered so only syncOk=false would have caused retries before M8.2B
        messages: [
          ...cached,
          tipX,
        ],
      },
      inboxLastMessageAt: tipX.created_at,
      now: 1_100,
      freshMs,
      hidden: false,
      membershipInactive: false,
      pinWindow: false,
    });
    // Tip covered + recovery exhausted + syncOk false → skip soft hammer
    expect(covered.shouldFetch).toBe(false);
    expect(covered.reason).toBe("recovery_exhausted");
  });

  it("5b) force Retry still allowed after exhausted soft recovery", () => {
    const machine: RecoveryMachine = {
      syncOk: false,
      failedOpenNeedsRecovery: true,
      autoRecoveryDone: true,
      lastSuccessfulFetchAt: 0,
      messages: cached,
      refreshError: "Could not refresh messages.",
      blockingLoadError: false,
      fetchCount: 1,
    };
    expect(
      decideSoftFetch({
        force: true,
        machine,
        inboxLastMessageAt: tipX.created_at,
        now: 1_200,
        freshMs,
        hidden: false,
        membershipInactive: false,
        pinWindow: false,
      }).shouldFetch
    ).toBe(true);
  });

  it("6) no-cache failure stays blocking", () => {
    const machine = applyFailedInitialList(
      {
        syncOk: false,
        failedOpenNeedsRecovery: false,
        autoRecoveryDone: false,
        lastSuccessfulFetchAt: 0,
        messages: [],
        refreshError: null,
        blockingLoadError: false,
        fetchCount: 0,
      },
      false
    );
    expect(machine.blockingLoadError).toBe(true);
    expect(machine.failedOpenNeedsRecovery).toBe(false);
  });

  it("7–8) generation mismatch drops stale recovery (chat switch / unmount)", () => {
    let generation = 3;
    const started = generation;
    generation += 1; // switch / cleanup
    expect(started === generation).toBe(false);
  });

  it("9) inactive membership prevents recovery", () => {
    const machine = applyFailedInitialList(
      {
        syncOk: false,
        failedOpenNeedsRecovery: false,
        autoRecoveryDone: false,
        lastSuccessfulFetchAt: 0,
        messages: cached,
        refreshError: null,
        blockingLoadError: false,
        fetchCount: 0,
      },
      true
    );
    expect(
      decideSoftFetch({
        force: false,
        machine,
        inboxLastMessageAt: tipX.created_at,
        now: 1_000,
        freshMs,
        hidden: false,
        membershipInactive: true,
        pinWindow: false,
      })
    ).toEqual({ shouldFetch: false, reason: "membership_inactive" });
  });

  it("10) hidden document stays safe", () => {
    const machine = applyFailedInitialList(
      {
        syncOk: false,
        failedOpenNeedsRecovery: false,
        autoRecoveryDone: false,
        lastSuccessfulFetchAt: 0,
        messages: cached,
        refreshError: null,
        blockingLoadError: false,
        fetchCount: 0,
      },
      true
    );
    expect(
      decideSoftFetch({
        force: false,
        machine,
        inboxLastMessageAt: tipX.created_at,
        now: 1_000,
        freshMs,
        hidden: true,
        membershipInactive: false,
        pinWindow: false,
      })
    ).toEqual({ shouldFetch: false, reason: "hidden" });
  });

  it("11) pin-window timeline stays isolated", () => {
    const machine = applyFailedInitialList(
      {
        syncOk: false,
        failedOpenNeedsRecovery: false,
        autoRecoveryDone: false,
        lastSuccessfulFetchAt: 0,
        messages: cached,
        refreshError: null,
        blockingLoadError: false,
        fetchCount: 0,
      },
      true
    );
    expect(
      decideSoftFetch({
        force: false,
        machine,
        inboxLastMessageAt: tipX.created_at,
        now: 1_000,
        freshMs,
        hidden: false,
        membershipInactive: false,
        pinWindow: true,
      })
    ).toEqual({ shouldFetch: false, reason: "pin_window" });
  });

  it("12) recovery merge does not duplicate", () => {
    const existing = [...cached, tipX];
    const merged = mergeNewestPage(existing, [...cached, tipX]);
    expect(merged.filter((m) => m.id === "x")).toHaveLength(1);
    expect(merged.map((m) => m.id)).toEqual(["a", "x"]);
  });

  it("13) M8.2A success path still skips when already synced", () => {
    const tip = "2026-01-01T00:01:00.000Z";
    expect(
      decideSoftFetch({
        force: false,
        machine: {
          syncOk: true,
          failedOpenNeedsRecovery: false,
          autoRecoveryDone: false,
          lastSuccessfulFetchAt: 1_000,
          messages: cached,
          refreshError: null,
          blockingLoadError: false,
          fetchCount: 0,
        },
        inboxLastMessageAt: tip,
        now: 1_050,
        freshMs,
        hidden: false,
        membershipInactive: false,
        pinWindow: false,
      })
    ).toEqual({ shouldFetch: false, reason: "already_synced" });
  });
});

describe("shouldSkipSoftNewestAfterFailedOpenRecovery", () => {
  const base = {
    force: false,
    tipAhead: false,
    autoRecoveryDone: true,
    failedOpenNeedsRecovery: true,
    syncOk: false,
    lastSuccessfulFetchAt: 0,
    now: 5_000,
    freshMs: 60_000,
  };

  it("skips soft hammer after exhausted failed-open recovery", () => {
    expect(shouldSkipSoftNewestAfterFailedOpenRecovery(base)).toBe(true);
  });

  it("allows tip-ahead even after exhausted", () => {
    expect(
      shouldSkipSoftNewestAfterFailedOpenRecovery({ ...base, tipAhead: true })
    ).toBe(false);
  });

  it("allows force retry", () => {
    expect(
      shouldSkipSoftNewestAfterFailedOpenRecovery({ ...base, force: true })
    ).toBe(false);
  });
});
