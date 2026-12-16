/**
 * Home Feed staged presentation — client-only chunking of an already-accepted page.
 *
 * Pagination (offset, lease, empty chains) stays on the full accepted page.
 * This module only plans presentation slices and gates enablement.
 *
 * Default: ENABLED for Home Feed (including Vite production / Capacitor bundles).
 *
 * Rollback to one-shot batch presentation (rebuild required):
 *   VITE_HOME_STAGED_PRESENT=false
 *
 * DEV diagnostics (`presentation_chunk_*` via __echoDebug) remain DEV-only in
 * ProgressiveFeed — they are not controlled by this enable switch.
 */

/**
 * Build-time rollback env key.
 * Unset / true / 1 → staged ON (default). false / 0 → batch fallback.
 */
export const HOME_FEED_STAGED_PRESENT_ENV = "VITE_HOME_STAGED_PRESENT";

/** First visible posts before yielding (bounded). */
export const HOME_FEED_STAGED_FIRST_CHUNK = 3;

/**
 * Max presentation commits per accepted page (first + remaining).
 * Remaining items are split evenly across leftover slots.
 */
export const HOME_FEED_STAGED_MAX_CHUNKS = 3;

let stagedPresentOverride: boolean | null = null;

/** Test override — null restores env / default gate. */
export function __setHomeFeedStagedPresentForTests(on: boolean | null): void {
  stagedPresentOverride = on;
}

/**
 * Parse `VITE_HOME_STAGED_PRESENT`. Default enabled when unset.
 * Only explicit false/0 disables (batch fallback).
 */
export function parseHomeFeedStagedPresentEnv(raw: unknown): boolean {
  if (raw === "false" || raw === "0") return false;
  if (raw === false || raw === 0) return false;
  return true;
}

/**
 * Whether Home Feed should use staged presentation (vs one-shot setItems).
 * Default ON. Set VITE_HOME_STAGED_PRESENT=false to restore batch mode.
 * Does not change pagination when false.
 */
export function isHomeFeedStagedPresentationEnabled(): boolean {
  if (stagedPresentOverride != null) return stagedPresentOverride;
  return parseHomeFeedStagedPresentEnv(
    import.meta.env.VITE_HOME_STAGED_PRESENT
  );
}

/** Home vertical surface only — not Profile / People ProgressiveFeed hosts. */
export function shouldUseHomeFeedStagedPresentation(opts: {
  enabled: boolean;
  errorPresentation?: string;
  tabId?: string;
  pageItemCount: number;
}): boolean {
  if (!opts.enabled) return false;
  if (opts.errorPresentation !== "home") return false;
  if (opts.tabId != null && opts.tabId !== "home") return false;
  // Single-chunk pages stay on the batch path (no scheduling overhead).
  return opts.pageItemCount > HOME_FEED_STAGED_FIRST_CHUNK;
}

/**
 * Plan chunk sizes that sum to `total`, preserve order, bound chunk count.
 * Example: total=15 → [3, 6, 6]; total=5 → [3, 2]; total=3 → [3].
 */
export function planHomeFeedPresentationChunks(
  total: number,
  options?: {
    firstChunk?: number;
    maxChunks?: number;
  }
): number[] {
  const n = Math.max(0, Math.floor(total));
  if (n === 0) return [];
  const firstChunk = Math.max(
    1,
    options?.firstChunk ?? HOME_FEED_STAGED_FIRST_CHUNK
  );
  const maxChunks = Math.max(
    1,
    options?.maxChunks ?? HOME_FEED_STAGED_MAX_CHUNKS
  );

  if (n <= firstChunk || maxChunks === 1) {
    return [n];
  }

  const first = Math.min(firstChunk, n);
  const remaining = n - first;
  const remainingSlots = Math.max(1, maxChunks - 1);
  const sizes: number[] = [first];
  let left = remaining;
  let slots = remainingSlots;
  while (left > 0 && slots > 0) {
    const size = Math.ceil(left / slots);
    sizes.push(size);
    left -= size;
    slots -= 1;
  }
  return sizes;
}

/** Slice `items` into ordered chunks from `planHomeFeedPresentationChunks`. */
export function sliceItemsIntoPresentationChunks<T>(
  items: T[],
  chunkSizes: number[]
): T[][] {
  const out: T[][] = [];
  let cursor = 0;
  for (const size of chunkSizes) {
    if (size <= 0) continue;
    out.push(items.slice(cursor, cursor + size));
    cursor += size;
  }
  if (cursor < items.length) {
    out.push(items.slice(cursor));
  }
  return out.filter((c) => c.length > 0);
}

/** Animation-frame boundaries required before the next staged chunk enqueues. */
export const HOME_FEED_STAGED_FRAME_BOUNDARIES = 2;

/**
 * Hidden→visible: wait this many rAF boundaries before IO pagination / soft
 * refresh / staged pumps resume. Same count as staged chunk gating so shell
 * paint can land first. Initial visible mount does not use this deferral.
 */
export const HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES =
  HOME_FEED_STAGED_FRAME_BOUNDARIES;

/**
 * Whether a staged presentation chunk may apply to React state.
 * Used at the setState updater boundary so an already-scheduled
 * `startTransition` cannot append rows after hide cancels the session.
 * Pure: no side effects — callers return `prev` when false.
 */
export function shouldApplyStagedItemsAppend(opts: {
  sessionToken: number;
  activeToken: number;
  visible: boolean;
  mounted: boolean;
}): boolean {
  if (!opts.mounted) return false;
  if (!opts.visible) return false;
  if (opts.sessionToken !== opts.activeToken) return false;
  return true;
}

/**
 * True when ProgressiveFeed may start nonessential work after a tab reveal.
 * Initial visible mount starts ready; genuine hidden→visible waits for the
 * activation gate to open after {@link HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES}.
 */
export function isTabActivationWorkReady(opts: {
  visible: boolean;
  activationReady: boolean;
}): boolean {
  if (!opts.visible) return false;
  return opts.activationReady;
}

export type HomeFeedStagedPendingCommit = {
  token: number;
  chunkIndex: number;
  chunkSize: number;
  /** Items length before this chunk was enqueued (session-cumulative accounting). */
  itemsLengthBefore: number;
  pageAcceptedAt: number;
  enqueuedAt: number;
  attemptId?: string;
  totalChunks: number;
};

/**
 * Schedule `run` after `frameCount` animation-frame callbacks.
 * Tracks every rAF id via `onSchedule` so callers can cancel both (or all) frames.
 * Returns a cancel function that stops the chain and cancels outstanding ids.
 */
export function scheduleAfterAnimationFrames(
  frameCount: number,
  run: () => void,
  opts?: {
    raf?: (cb: FrameRequestCallback) => number;
    caf?: (id: number) => void;
    onSchedule?: (id: number) => void;
  }
): () => void {
  const raf =
    opts?.raf ??
    (typeof requestAnimationFrame === "function"
      ? requestAnimationFrame.bind(
          typeof window !== "undefined" ? window : globalThis
        )
      : (cb: FrameRequestCallback) => {
          const t = setTimeout(() => cb(0), 0);
          return t as unknown as number;
        });
  const caf =
    opts?.caf ??
    (typeof cancelAnimationFrame === "function"
      ? cancelAnimationFrame.bind(
          typeof window !== "undefined" ? window : globalThis
        )
      : (id: number) =>
          clearTimeout(id as unknown as ReturnType<typeof setTimeout>));

  const ids: number[] = [];
  let cancelled = false;
  let remaining = Math.max(1, Math.floor(frameCount));

  const step: FrameRequestCallback = () => {
    if (cancelled) return;
    remaining -= 1;
    if (remaining <= 0) {
      run();
      return;
    }
    const id = raf(step);
    ids.push(id);
    opts?.onSchedule?.(id);
  };

  const first = raf(step);
  ids.push(first);
  opts?.onSchedule?.(first);

  return () => {
    cancelled = true;
    for (const id of ids) {
      try {
        caf(id);
      } catch {
        /* ignore */
      }
    }
    ids.length = 0;
  };
}

/**
 * FIFO: consume pending staged commits when `itemsLength` has grown enough
 * for the next chunk. Handles React batching several chunks into one commit
 * by attributing cumulative slice sizes in order.
 */
export function takeStagedCommitsReadyForReactCommit(
  pending: HomeFeedStagedPendingCommit[],
  itemsLength: number,
  lastCommittedLength: number,
  activeToken: number
): {
  ready: HomeFeedStagedPendingCommit[];
  nextCommittedLength: number;
  remaining: HomeFeedStagedPendingCommit[];
} {
  const remaining = [...pending];
  const ready: HomeFeedStagedPendingCommit[] = [];
  let committed = lastCommittedLength;

  while (remaining.length > 0) {
    const head = remaining[0]!;
    if (head.token !== activeToken) {
      remaining.shift();
      continue;
    }
    if (itemsLength <= committed) break;

    const sliceEnd = committed + Math.max(0, head.chunkSize);
    if (head.chunkSize <= 0) {
      remaining.shift();
      ready.push(head);
      continue;
    }

    if (itemsLength >= sliceEnd) {
      remaining.shift();
      ready.push(head);
      committed = sliceEnd;
      continue;
    }

    // Partial growth (dedupe) — attribute once and advance to actual length.
    remaining.shift();
    ready.push(head);
    committed = itemsLength;
  }

  return { ready, nextCommittedLength: committed, remaining };
}

/**
 * One accepted page's presentation session.
 * `finalEpoch` is armed when the last chunk's setState is scheduled.
 * Completion is a later render whose epoch matches — not that schedule.
 */
export type StagedPresentationSettlement = {
  token: number;
  finalEpoch: number | null;
  settled: boolean;
};

export function beginStagedPresentationSettlement(
  token: number
): StagedPresentationSettlement {
  return { token, finalEpoch: null, settled: false };
}

/** Record the epoch of the render that will contain the last chunk. */
export function armStagedPresentationFinalEpoch(
  settlement: StagedPresentationSettlement,
  token: number,
  epoch: number
): void {
  if (settlement.settled) return;
  if (settlement.token !== token) return;
  settlement.finalEpoch = epoch;
}

/**
 * True exactly once, when this render is the active session's final epoch.
 * A newer token, an earlier epoch, or a second call does not settle.
 * Null session (cancel / supersede) does not settle and does not stick.
 */
export function consumeStagedPresentationSettlement(opts: {
  settlement: StagedPresentationSettlement | null;
  activeToken: number;
  presentationEpoch: number;
}): boolean {
  const settlement = opts.settlement;
  if (!settlement || settlement.settled) return false;
  if (settlement.token !== opts.activeToken) return false;
  if (settlement.finalEpoch == null) return false;
  if (opts.presentationEpoch !== settlement.finalEpoch) return false;
  settlement.settled = true;
  return true;
}
