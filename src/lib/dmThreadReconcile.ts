/**
 * M1-0 / M8.2A / M8.2C — Decide when an open thread must refetch the newest page.
 * Inbox tip can advance without a thread INSERT; SUBSCRIBED ≠ complete cache.
 * M8.2A: soft gate once after initial load (post-open).
 * M8.2C: same soft gate after Back to latest restores the snapshot.
 */

import type { MessageRow } from "../api/services/messaging";
import { tipFromMessages } from "./dmMessageMerge";

export type InboxTipCompareInput = {
  /** conversations.last_message_at from inbox cache / preview patch */
  inboxLastMessageAt: string | null | undefined;
  /** Newest chronological message created_at in the open thread (or null if empty) */
  threadTipCreatedAt: string | null | undefined;
};

/**
 * True when the inbox tip is strictly newer than the thread tip.
 * Equal timestamps count as covered (no forced refetch).
 */
export function inboxTipIsNewerThanThread(
  input: InboxTipCompareInput
): boolean {
  const inboxRaw = input.inboxLastMessageAt?.trim();
  if (!inboxRaw) return false;
  const inboxMs = Date.parse(inboxRaw);
  if (!Number.isFinite(inboxMs)) return false;

  const tipRaw = input.threadTipCreatedAt?.trim();
  if (!tipRaw) return true;
  const tipMs = Date.parse(tipRaw);
  if (!Number.isFinite(tipMs)) return true;

  return inboxMs > tipMs;
}

export function threadTipCreatedAtFromMessages(
  messages: readonly Pick<MessageRow, "created_at" | "id">[]
): string | null {
  const tip = tipFromMessages(messages as MessageRow[]);
  return tip?.created_at ?? null;
}

export type ShouldSkipFocusNewestReconcileInput = {
  force: boolean;
  /** Last newest-page listMessages completed successfully for this open session. */
  syncOk: boolean;
  lastSuccessfulFetchAt: number;
  now: number;
  freshMs: number;
  inboxLastMessageAt: string | null | undefined;
  threadTipCreatedAt: string | null | undefined;
};

/**
 * Skip only when we recently confirmed sync AND the inbox tip is not ahead.
 * Never uses Realtime SUBSCRIBED as proof of completeness.
 */
export function shouldSkipFocusNewestReconcile(
  input: ShouldSkipFocusNewestReconcileInput
): boolean {
  if (input.force) return false;
  if (!input.syncOk) return false;
  if (input.now - input.lastSuccessfulFetchAt >= input.freshMs) return false;
  if (
    inboxTipIsNewerThanThread({
      inboxLastMessageAt: input.inboxLastMessageAt,
      threadTipCreatedAt: input.threadTipCreatedAt,
    })
  ) {
    return false;
  }
  return true;
}

export function readInboxLastMessageAt(
  viewerUserId: string | null | undefined,
  conversationId: string,
  getInbox: (
    viewerUserId: string
  ) => { conversations: { conversation_id: string; last_message_at: string | null }[] } | null
): string | null {
  const viewer = (viewerUserId ?? "").trim();
  const id = conversationId.trim();
  if (!viewer || !id) return null;
  const entry = getInbox(viewer);
  const row = entry?.conversations.find((r) => r.conversation_id === id);
  return row?.last_message_at ?? null;
}

/**
 * M8.2B — Initial listMessages failure handling.
 * Usable cache → keep timeline visible and allow one auto recovery (no blocking loadError).
 * No cache → blocking loadError / existing empty-error UX.
 */
export function decideFailedInitialListHandling(
  hasUsableCachedMessages: boolean
): "blocking_load_error" | "preserve_cache_and_recover" {
  return hasUsableCachedMessages
    ? "preserve_cache_and_recover"
    : "blocking_load_error";
}

export type FailedOpenSoftRecoverySkipInput = {
  force: boolean;
  tipAhead: boolean;
  /** Open cycle already consumed its one automatic recovery attempt. */
  autoRecoveryDone: boolean;
  /**
   * True when this open cycle's initial listMessages failed with usable cache
   * (or equivalent catch-path) and still needs recovery semantics.
   */
  failedOpenNeedsRecovery: boolean;
  syncOk: boolean;
  lastSuccessfulFetchAt: number;
  now: number;
  freshMs: number;
};

/**
 * M8.2B — After the one-shot failed-open auto recovery, do not soft-retry
 * solely because syncOk is still false (network still down).
 * Force, tip-ahead, and a later stale successful window still allow fetch.
 */
export function shouldSkipSoftNewestAfterFailedOpenRecovery(
  input: FailedOpenSoftRecoverySkipInput
): boolean {
  if (input.force) return false;
  if (input.tipAhead) return false;
  if (!input.failedOpenNeedsRecovery) return false;
  if (!input.autoRecoveryDone) return false;
  if (input.syncOk) return false;
  if (
    input.lastSuccessfulFetchAt > 0 &&
    input.now - input.lastSuccessfulFetchAt >= input.freshMs
  ) {
    return false;
  }
  return true;
}
