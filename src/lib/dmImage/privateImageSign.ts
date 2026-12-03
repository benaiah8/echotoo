/**
 * Shared private-image sign queue (bubble + fullscreen viewer).
 * Deduplicates concurrent sign requests per viewer+message.
 */

import { signDmImageMessages } from "../../api/services/dmImage";
import { signedUrlRefreshAt } from "./clientPolicy";
import {
  getDmPrivateSignedView,
  invalidateDmPrivateSignedView,
  setDmPrivateSignedView,
  type DmPrivateSignedView,
} from "./privateImageCache";

const TRANSIENT_RETRY_MS = 15_000;

type QueuedSign = { viewerUserId: string; messageId: string };

const inflight = new Map<string, Promise<DmPrivateSignedView>>();
let queued: QueuedSign[] = [];
let flushPromise: Promise<void> | null = null;

function viewKey(viewerUserId: string, messageId: string): string {
  return `${viewerUserId.trim()}:${messageId.trim()}`;
}

async function processSignBatch(batch: QueuedSign[]): Promise<void> {
  if (batch.length === 0) return;

  const byViewer = new Map<string, string[]>();
  for (const item of batch) {
    const viewer = item.viewerUserId.trim();
    const id = item.messageId.trim();
    if (!viewer || !id) continue;
    const list = byViewer.get(viewer) ?? [];
    list.push(id);
    byViewer.set(viewer, list);
  }

  const now = Date.now();
  for (const [viewerUserId, messageIds] of byViewer) {
    const uniqueIds = [...new Set(messageIds)];
    const signed = await signDmImageMessages(uniqueIds);
    if (signed.error || !signed.data) {
      for (const id of uniqueIds) {
        setDmPrivateSignedView(viewerUserId, id, {
          url: null,
          objectUrl: null,
          expired: false,
          refreshAfter: now + TRANSIENT_RETRY_MS,
          failureKind: "signing_failure",
        });
      }
      continue;
    }

    const seen = new Set<string>();
    for (const row of signed.data) {
      seen.add(row.messageId);
      if (row.expired) {
        setDmPrivateSignedView(viewerUserId, row.messageId, {
          url: null,
          objectUrl: null,
          expired: true,
          refreshAfter: Number.POSITIVE_INFINITY,
          failureKind: null,
        });
        continue;
      }
      if (!row.signedUrl) {
        setDmPrivateSignedView(viewerUserId, row.messageId, {
          url: null,
          objectUrl: null,
          expired: false,
          refreshAfter: now + TRANSIENT_RETRY_MS,
          failureKind: "signing_failure",
        });
        continue;
      }
      setDmPrivateSignedView(viewerUserId, row.messageId, {
        url: row.signedUrl,
        objectUrl: null,
        expired: false,
        refreshAfter: signedUrlRefreshAt(now, row.expiresIn ?? undefined),
        failureKind: null,
      });
    }

    for (const id of uniqueIds) {
      if (seen.has(id)) continue;
      setDmPrivateSignedView(viewerUserId, id, {
        url: null,
        objectUrl: null,
        expired: false,
        refreshAfter: now + TRANSIENT_RETRY_MS,
        failureKind: "not_readable",
      });
    }
  }
}

async function drainSignQueue(): Promise<void> {
  while (queued.length > 0) {
    const batch = queued;
    queued = [];
    await processSignBatch(batch);
  }
}

function ensureFlush(): Promise<void> {
  if (flushPromise) return flushPromise;
  flushPromise = drainSignQueue().finally(() => {
    flushPromise = null;
    if (queued.length > 0) {
      void ensureFlush();
    }
  });
  return flushPromise;
}

/**
 * Load or refresh an authorized signed view. Reuses a still-fresh cache entry.
 * Concurrent callers for the same key share one in-flight promise.
 */
export function loadSignedPrivateImage(
  viewerUserId: string,
  messageId: string
): Promise<DmPrivateSignedView> {
  const key = viewKey(viewerUserId, messageId);
  const fresh = getDmPrivateSignedView(viewerUserId, messageId, Date.now());
  if (fresh && !fresh.failureKind) return Promise.resolve(fresh);
  if (fresh?.failureKind && Date.now() < fresh.refreshAfter) {
    return Promise.resolve(fresh);
  }

  const existing = inflight.get(key);
  if (existing) return existing;

  queued.push({ viewerUserId, messageId });
  const pending = ensureFlush();
  const promise = pending.then(
    () =>
      getDmPrivateSignedView(viewerUserId, messageId, Date.now()) ?? {
        url: null,
        objectUrl: null,
        expired: false,
        refreshAfter: Date.now() + TRANSIENT_RETRY_MS,
        failureKind: "signing_failure" as const,
      }
  );
  inflight.set(key, promise);
  void promise.finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
  return promise;
}

/** Drop cache then sign again (one-shot recovery). */
export function resignSignedPrivateImage(
  viewerUserId: string,
  messageId: string
): Promise<DmPrivateSignedView> {
  invalidateDmPrivateSignedView(viewerUserId, messageId);
  return loadSignedPrivateImage(viewerUserId, messageId);
}

/** Test/helper: whether a flush is currently coalescing sign requests. */
export function dmImageSignFlushInFlight(): boolean {
  return flushPromise != null;
}

export function invalidateDmImageUrl(
  messageId: string,
  viewerUserId?: string | null
): void {
  const viewer = (viewerUserId ?? "").trim();
  if (viewer) {
    invalidateDmPrivateSignedView(viewer, messageId);
  }
}
