/**
 * DEV-only People Discover request→presentation timeline.
 *
 * Opt-in:
 *   localStorage.setItem('DBG_DISCOVER_LOAD_PRESENT','1'); location.reload();
 *
 * Capture:
 *   __echoDebug.discoverLoad()
 *   // or window.__echoDiscoverLoad()
 *
 * Observation only — no fetch/order/cache/UI behavior changes.
 */

import { scheduleAfterAnimationFrames } from "../progressiveFeedStagedPresentation";

export const DISCOVER_LOAD_PRESENT_DEBUG_FLAG = "DBG_DISCOVER_LOAD_PRESENT";
export const DISCOVER_LOAD_PRESENT_EVENT_LIMIT = 120;

export type DiscoverLoadAttemptReason =
  | "cold"
  | "cache_hit"
  | "soft_revalidate"
  | "filter"
  | "hard_refresh"
  | "load_more"
  | "tab_return";

/** Presentation owner lane — attempt/generation/pending commits are per-surface. */
export type DiscoverLoadPresentSurface =
  | "combined"
  | "discover"
  | "pair_up";

export type DiscoverLoadDebugEvent = {
  t: number;
  dtMs: number;
  type: string;
  attemptId: string;
  detail?: Record<string, unknown>;
};

type PendingCommit = {
  attemptId: string;
  expectedMinRows: number;
  acceptedAt: number;
  generation: number;
  surface: DiscoverLoadPresentSurface;
};

type SurfaceLane = {
  activeAttemptId: string | null;
  activeAttemptStartedAt: number;
  activeGeneration: number | null;
  lastCommittedRows: number;
  pendingCommits: PendingCommit[];
};

function emptyLane(): SurfaceLane {
  return {
    activeAttemptId: null,
    activeAttemptStartedAt: 0,
    activeGeneration: null,
    lastCommittedRows: -1,
    pendingCommits: [],
  };
}

/** Per-surface ownership — Combined cannot steal Discover/pair_up commits. */
const surfaceState: Record<DiscoverLoadPresentSurface, SurfaceLane> = {
  combined: emptyLane(),
  discover: emptyLane(),
  pair_up: emptyLane(),
};

const attemptStartedAtById = new Map<string, number>();
const attemptSurfaceById = new Map<string, DiscoverLoadPresentSurface>();

let flagOverride: boolean | null = null;
let attemptSeq = 0;
let lastSkeletonVisible: boolean | null = null;
let lastTabVisible: boolean | null = null;
const events: DiscoverLoadDebugEvent[] = [];
const paintRafIds: number[] = [];

function resolveSurface(
  surface?: DiscoverLoadPresentSurface | null
): DiscoverLoadPresentSurface {
  return surface ?? "discover";
}

function laneFor(surface?: DiscoverLoadPresentSurface | null): SurfaceLane {
  return surfaceState[resolveSurface(surface)];
}

/** Best-effort active attempt for skeleton/tab / staged notes without a surface. */
function anyActiveAttemptId(): string | null {
  return (
    surfaceState.combined.activeAttemptId ||
    surfaceState.discover.activeAttemptId ||
    surfaceState.pair_up.activeAttemptId
  );
}

export function __setDiscoverLoadPresentDebugFlagForTests(
  on: boolean | null
): void {
  flagOverride = on;
}

export function isDiscoverLoadPresentDebugEnabled(): boolean {
  if (flagOverride != null) return flagOverride;
  if (!import.meta.env.DEV) return false;
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(DISCOVER_LOAD_PRESENT_DEBUG_FLAG) === "1"
    );
  } catch {
    return false;
  }
}

function now(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function push(
  type: string,
  attemptId: string,
  detail?: Record<string, unknown>
): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const t = now();
  const started = attemptStartedAtById.get(attemptId) ?? t;
  const surface =
    (detail?.surface as DiscoverLoadPresentSurface | undefined) ??
    attemptSurfaceById.get(attemptId) ??
    null;
  events.push({
    t,
    dtMs: Math.max(0, Math.round(t - started)),
    type,
    attemptId,
    detail: detail
      ? { ...detail, surface: detail.surface ?? surface }
      : surface
        ? { surface }
        : undefined,
  });
  while (events.length > DISCOVER_LOAD_PRESENT_EVENT_LIMIT) {
    events.shift();
  }
}

function nextAttemptId(
  reason: DiscoverLoadAttemptReason,
  surface: DiscoverLoadPresentSurface
): string {
  attemptSeq += 1;
  return `dl-${surface}-${reason}-${attemptSeq}`;
}

function resolveAttemptId(
  inputAttemptId: string | undefined,
  surface: DiscoverLoadPresentSurface
): string | null {
  if (inputAttemptId && inputAttemptId.length > 0) return inputAttemptId;
  return laneFor(surface).activeAttemptId;
}

/** Begin a Discover load/presentation attempt. Returns attemptId or "". */
export function noteDiscoverLoadAttemptStart(input: {
  reason: DiscoverLoadAttemptReason;
  generation: number;
  force?: boolean;
  background?: boolean;
  peopleActive?: boolean;
  surface?: DiscoverLoadPresentSurface;
}): string {
  if (!isDiscoverLoadPresentDebugEnabled()) return "";
  const surface = resolveSurface(input.surface);
  const lane = laneFor(surface);
  const attemptId = nextAttemptId(input.reason, surface);
  const started = now();
  lane.activeAttemptId = attemptId;
  lane.activeAttemptStartedAt = started;
  lane.activeGeneration = input.generation;
  lane.lastCommittedRows = -1;
  attemptStartedAtById.set(attemptId, started);
  attemptSurfaceById.set(attemptId, surface);
  push("discover_load_attempt_start", attemptId, {
    reason: input.reason,
    generation: input.generation,
    force: input.force ?? null,
    background: input.background ?? null,
    peopleActive: input.peopleActive ?? null,
    surface,
    signal: "request_or_activation",
  });
  return attemptId;
}

export function noteDiscoverLoadCacheHit(input: {
  attemptId?: string;
  generation: number;
  candidateCount: number;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = resolveSurface(
    input.surface ??
      (input.attemptId ? attemptSurfaceById.get(input.attemptId) : null)
  );
  const attemptId =
    resolveAttemptId(input.attemptId, surface) ||
    noteDiscoverLoadAttemptStart({
      reason: "cache_hit",
      generation: input.generation,
      background: false,
      peopleActive: true,
      surface,
    });
  push("discover_load_cache_hit", attemptId, {
    generation: input.generation,
    candidateCount: input.candidateCount,
    source: "page0_cache",
    surface,
  });
  noteDiscoverLoadCandidatesAccepted({
    attemptId,
    generation: input.generation,
    candidateCount: input.candidateCount,
    source: "cache",
    surface,
  });
}

export function noteDiscoverLoadRequestStart(input: {
  attemptId?: string;
  generation: number;
  reason: DiscoverLoadAttemptReason;
  force?: boolean;
  background?: boolean;
  peopleActive?: boolean;
  surface?: DiscoverLoadPresentSurface;
}): string {
  if (!isDiscoverLoadPresentDebugEnabled()) return "";
  const surface = resolveSurface(input.surface);
  const attemptId =
    input.attemptId && input.attemptId.length > 0
      ? input.attemptId
      : noteDiscoverLoadAttemptStart({
          reason: input.reason,
          generation: input.generation,
          force: input.force,
          background: input.background,
          peopleActive: input.peopleActive,
          surface,
        });
  attemptSurfaceById.set(attemptId, surface);
  push("discover_load_request_start", attemptId, {
    generation: input.generation,
    reason: input.reason,
    force: input.force ?? null,
    background: input.background ?? null,
    surface,
  });
  return attemptId;
}

export function noteDiscoverLoadRpcComplete(input: {
  attemptId?: string;
  generation: number;
  candidateCount: number;
  hasMore?: boolean;
  ok?: boolean;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = resolveSurface(
    input.surface ??
      (input.attemptId ? attemptSurfaceById.get(input.attemptId) : null)
  );
  const attemptId = resolveAttemptId(input.attemptId, surface);
  if (!attemptId) return;
  push("discover_load_rpc_complete", attemptId, {
    generation: input.generation,
    candidateCount: input.candidateCount,
    hasMore: input.hasMore ?? null,
    ok: input.ok !== false,
    surface,
  });
}

export function noteDiscoverLoadCandidatesAccepted(input: {
  attemptId?: string;
  generation: number;
  candidateCount: number;
  source: "cache" | "rpc" | "load_more" | "hard_refresh";
  softTailPreserved?: boolean;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = resolveSurface(
    input.surface ??
      (input.attemptId ? attemptSurfaceById.get(input.attemptId) : null)
  );
  const attemptId = resolveAttemptId(input.attemptId, surface);
  if (!attemptId) return;
  const acceptedAt = now();
  push("discover_load_candidates_accepted", attemptId, {
    generation: input.generation,
    candidateCount: input.candidateCount,
    source: input.source,
    softTailPreserved: input.softTailPreserved ?? false,
    signal: "state_enqueue_not_react_commit",
    surface,
  });
  laneFor(surface).pendingCommits.push({
    attemptId,
    expectedMinRows: Math.max(0, input.candidateCount),
    acceptedAt,
    generation: input.generation,
    surface,
  });
}

export function noteDiscoverLoadCandidatesDiscarded(input: {
  attemptId?: string;
  generation: number;
  reason:
    | "stale_generation"
    | "user_changed"
    | "window_changed"
    | "people_inactive"
    | "disabled"
    | "superseded_continuation";
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = resolveSurface(
    input.surface ??
      (input.attemptId ? attemptSurfaceById.get(input.attemptId) : null)
  );
  const attemptId =
    resolveAttemptId(input.attemptId, surface) || "dl-unknown";
  push("discover_load_candidates_discarded", attemptId, {
    generation: input.generation,
    reason: input.reason,
    surface,
  });
  const lane = laneFor(surface);
  for (let i = lane.pendingCommits.length - 1; i >= 0; i -= 1) {
    if (lane.pendingCommits[i]!.generation === input.generation) {
      lane.pendingCommits.splice(i, 1);
    }
  }
}

/**
 * Call from Discover list useLayoutEffect when rendered row count changes.
 * Emits react_commit then schedules double-rAF paint_opportunity.
 * Pending commits are matched only within the same surface lane.
 */
export function noteDiscoverLoadReactCommit(input: {
  renderedRowCount: number;
  generation?: number | null;
  /** Full accepted candidate count (may exceed mounted/presented). */
  acceptedCount?: number;
  /** Currently mounted/presented count under staging. */
  presentedCount?: number;
  stagingActive?: boolean;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = resolveSurface(input.surface);
  const lane = laneFor(surface);
  if (lane.pendingCommits.length === 0) return;
  if (input.renderedRowCount === lane.lastCommittedRows) return;

  const ready: PendingCommit[] = [];
  while (lane.pendingCommits.length > 0) {
    const head = lane.pendingCommits[0]!;
    if (head.surface !== surface) {
      lane.pendingCommits.shift();
      continue;
    }
    if (
      input.generation != null &&
      lane.activeGeneration != null &&
      head.generation !== lane.activeGeneration &&
      head.generation !== input.generation
    ) {
      lane.pendingCommits.shift();
      continue;
    }
    // Accept commit when list has any rows after accept, or empty settle.
    // Staged first useful commit counts even when below full accepted size.
    if (input.renderedRowCount > 0 || head.expectedMinRows === 0) {
      ready.push(head);
      lane.pendingCommits.shift();
      // One layout pass attributes one pending accept (FIFO).
      break;
    }
    break;
  }

  if (ready.length === 0) return;
  lane.lastCommittedRows = input.renderedRowCount;
  const row = ready[0]!;
  const commitAt = now();
  push("discover_load_react_commit", row.attemptId, {
    renderedRowCount: input.renderedRowCount,
    expectedMinRows: row.expectedMinRows,
    acceptedCount: input.acceptedCount ?? row.expectedMinRows,
    presentedCount: input.presentedCount ?? input.renderedRowCount,
    stagingActive: input.stagingActive ?? false,
    acceptToCommitMs: Math.round(commitAt - row.acceptedAt),
    generation: row.generation,
    surface,
    signal: "useLayoutEffect_list_rows",
  });

  scheduleAfterAnimationFrames(
    2,
    () => {
      if (!isDiscoverLoadPresentDebugEnabled()) return;
      const paintedAt = now();
      push("discover_load_paint_opportunity", row.attemptId, {
        renderedRowCount: input.renderedRowCount,
        acceptedCount: input.acceptedCount ?? row.expectedMinRows,
        presentedCount: input.presentedCount ?? input.renderedRowCount,
        acceptToPaintOpportunityMs: Math.round(paintedAt - row.acceptedAt),
        surface,
        caveat: "double_rAF_not_pixel_proof",
      });
    },
    {
      onSchedule: (id) => {
        paintRafIds.push(id);
      },
    }
  );
}

export function noteDiscoverLoadSkeleton(input: {
  visible: boolean;
  renderedRowCount?: number;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  if (lastSkeletonVisible === input.visible) return;
  lastSkeletonVisible = input.visible;
  const surface = input.surface ? resolveSurface(input.surface) : null;
  const attemptId =
    (surface ? laneFor(surface).activeAttemptId : null) ||
    anyActiveAttemptId() ||
    "dl-skeleton";
  push(
    input.visible ? "discover_load_skeleton_show" : "discover_load_skeleton_hide",
    attemptId,
    {
      renderedRowCount: input.renderedRowCount ?? null,
      surface: surface ?? attemptSurfaceById.get(attemptId) ?? null,
    }
  );
}

export function noteDiscoverLoadTabVisibility(input: {
  visible: boolean;
  generation?: number | null;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  if (lastTabVisible === input.visible) return;
  lastTabVisible = input.visible;
  const surface = input.surface ? resolveSurface(input.surface) : null;
  const lane = surface ? laneFor(surface) : null;
  const attemptId =
    lane?.activeAttemptId || anyActiveAttemptId() || "dl-tab";
  push(
    input.visible ? "discover_load_tab_visible" : "discover_load_tab_hidden",
    attemptId,
    {
      generation:
        input.generation ??
        lane?.activeGeneration ??
        null,
      surface: surface ?? attemptSurfaceById.get(attemptId) ?? null,
    }
  );
  if (!input.visible) {
    // Hidden tab: cancel pending paint probes; keep history.
    for (const id of paintRafIds) {
      try {
        cancelAnimationFrame(id);
      } catch {
        /* ignore */
      }
    }
    paintRafIds.length = 0;
  }
}

export function noteDiscoverLoadGenerationBump(input: {
  attemptId?: string;
  generation: number;
  reason: "filter" | "hard_refresh" | "account" | "scope" | "initial" | "other";
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = resolveSurface(
    input.surface ??
      (input.attemptId ? attemptSurfaceById.get(input.attemptId) : null)
  );
  const lane = laneFor(surface);
  lane.activeGeneration = input.generation;
  lane.pendingCommits.length = 0;
  const attemptId =
    resolveAttemptId(input.attemptId, surface) || "dl-gen";
  push("discover_load_generation_bump", attemptId, {
    generation: input.generation,
    reason: input.reason,
    surface,
  });
}

/* ── DEV staged-presentation notes (DBG_DISCOVER_STAGED_PRESENT) ── */

function stagedAttemptId(surface?: DiscoverLoadPresentSurface): string {
  if (surface) {
    return laneFor(surface).activeAttemptId || `dl-staged-${surface}`;
  }
  return anyActiveAttemptId() || "dl-staged";
}

export function noteDiscoverStagedSessionStart(input: {
  acceptedCount: number;
  presentedCount: number;
  totalChunks: number;
  mode: string;
  /** Staging generation — late callbacks from older gens must be ignored. */
  generation?: number;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = input.surface ? resolveSurface(input.surface) : undefined;
  push("discover_staged_session_start", stagedAttemptId(surface), {
    acceptedCount: input.acceptedCount,
    presentedCount: input.presentedCount,
    totalChunks: input.totalChunks,
    mode: input.mode,
    generation: input.generation ?? null,
    surface: surface ?? null,
  });
}

export function noteDiscoverStagedChunkEnqueued(input: {
  chunkIndex: number;
  chunkSize: number;
  presentedCount: number;
  acceptedCount: number;
  generation?: number;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = input.surface ? resolveSurface(input.surface) : undefined;
  push("discover_staged_chunk_enqueued", stagedAttemptId(surface), {
    chunkIndex: input.chunkIndex,
    chunkSize: input.chunkSize,
    presentedCount: input.presentedCount,
    acceptedCount: input.acceptedCount,
    generation: input.generation ?? null,
    signal: "state_enqueue_not_react_commit",
    surface: surface ?? null,
  });
}

export function noteDiscoverStagedFirstUseful(input: {
  presentedCount: number;
  acceptedCount: number;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = input.surface ? resolveSurface(input.surface) : undefined;
  push("discover_staged_first_useful", stagedAttemptId(surface), {
    presentedCount: input.presentedCount,
    acceptedCount: input.acceptedCount,
    surface: surface ?? null,
  });
}

export function noteDiscoverStagedComplete(input: {
  acceptedCount: number;
  presentedCount: number;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = input.surface ? resolveSurface(input.surface) : undefined;
  push("discover_staged_complete", stagedAttemptId(surface), {
    acceptedCount: input.acceptedCount,
    presentedCount: input.presentedCount,
    surface: surface ?? null,
    // Same turn as setPresentedRows. Consumers read the batched render, not this note.
    signal: "batched_with_row_update",
  });
}

export function noteDiscoverStagedCancelled(input: {
  reason: string;
  surface?: DiscoverLoadPresentSurface;
}): void {
  if (!isDiscoverLoadPresentDebugEnabled()) return;
  const surface = input.surface ? resolveSurface(input.surface) : undefined;
  push("discover_staged_cancelled", stagedAttemptId(surface), {
    reason: input.reason,
    surface: surface ?? null,
  });
}

export function getDiscoverLoadPresentTimeline(): DiscoverLoadDebugEvent[] {
  return events.map((e) => ({
    ...e,
    detail: e.detail ? { ...e.detail } : undefined,
  }));
}

export function getDiscoverLoadPresentSummary(): {
  timeline: DiscoverLoadDebugEvent[];
  attempts: Array<Record<string, unknown>>;
  interpretation: string[];
} {
  const timeline = getDiscoverLoadPresentTimeline();
  const byAttempt = new Map<string, DiscoverLoadDebugEvent[]>();
  for (const e of timeline) {
    const list = byAttempt.get(e.attemptId) ?? [];
    list.push(e);
    byAttempt.set(e.attemptId, list);
  }

  const attempts: Array<Record<string, unknown>> = [];
  const interpretation: string[] = [];

  for (const [attemptId, rows] of byAttempt) {
    const start = rows.find((r) => r.type === "discover_load_attempt_start");
    const req = rows.find((r) => r.type === "discover_load_request_start");
    const cache = rows.find((r) => r.type === "discover_load_cache_hit");
    const rpc = rows.find((r) => r.type === "discover_load_rpc_complete");
    const accepted = rows.find(
      (r) => r.type === "discover_load_candidates_accepted"
    );
    const commit = rows.find((r) => r.type === "discover_load_react_commit");
    const paint = rows.find(
      (r) => r.type === "discover_load_paint_opportunity"
    );
    const discarded = rows.find(
      (r) => r.type === "discover_load_candidates_discarded"
    );

    const requestLatencyMs =
      rpc && req
        ? Math.round(rpc.t - req.t)
        : cache && start
          ? Math.round(cache.t - start.t)
          : null;
    const acceptToCommitMs =
      typeof commit?.detail?.acceptToCommitMs === "number"
        ? commit.detail.acceptToCommitMs
        : commit && accepted
          ? Math.round(commit.t - accepted.t)
          : null;
    const acceptToPaintMs =
      typeof paint?.detail?.acceptToPaintOpportunityMs === "number"
        ? paint.detail.acceptToPaintOpportunityMs
        : paint && accepted
          ? Math.round(paint.t - accepted.t)
          : null;

    const stagedFirst = rows.find((r) => r.type === "discover_staged_first_useful");
    const stagedComplete = rows.find((r) => r.type === "discover_staged_complete");
    const stagedChunks = rows.filter(
      (r) => r.type === "discover_staged_chunk_enqueued"
    );
    // Dedupe inflated counts from overlapping gens: unique presented watermarks.
    const stagedPresentedWatermarks = new Set(
      stagedChunks
        .map((r) => r.detail?.presentedCount)
        .filter((n): n is number => typeof n === "number")
    );

    attempts.push({
      attemptId,
      reason: start?.detail?.reason ?? null,
      requestLatencyMs,
      acceptToCommitMs,
      acceptToPaintOpportunityMs: acceptToPaintMs,
      candidateCount: accepted?.detail?.candidateCount ?? null,
      presentedCount:
        stagedComplete?.detail?.presentedCount ??
        stagedFirst?.detail?.presentedCount ??
        commit?.detail?.renderedRowCount ??
        null,
      acceptedCount:
        stagedComplete?.detail?.acceptedCount ??
        accepted?.detail?.candidateCount ??
        null,
      stagedChunkCount: stagedPresentedWatermarks.size || stagedChunks.length,
      stagedChunkEventsRaw: stagedChunks.length,
      discarded: discarded?.detail?.reason ?? null,
      hadCacheHit: Boolean(cache),
      hadRpc: Boolean(rpc),
    });

    if (
      requestLatencyMs != null &&
      acceptToCommitMs != null &&
      acceptToCommitMs > requestLatencyMs &&
      acceptToCommitMs > 50
    ) {
      interpretation.push(
        `${attemptId}: React commit after accept (${acceptToCommitMs}ms) exceeded request latency (${requestLatencyMs}ms) — presentation may dominate.`
      );
    } else if (
      requestLatencyMs != null &&
      acceptToCommitMs != null &&
      requestLatencyMs > acceptToCommitMs * 2 &&
      requestLatencyMs > 100
    ) {
      interpretation.push(
        `${attemptId}: request/RPC (${requestLatencyMs}ms) dominates vs accept→commit (${acceptToCommitMs}ms).`
      );
    }
  }

  if (attempts.length === 0) {
    interpretation.push(
      "No Discover load attempts recorded. Set localStorage DBG_DISCOVER_LOAD_PRESENT=1 and reload, then exercise Discover."
    );
  }

  return { timeline, attempts, interpretation };
}

export function __resetDiscoverLoadPresentDebugForTests(): void {
  for (const id of paintRafIds) {
    try {
      cancelAnimationFrame(id);
    } catch {
      /* ignore */
    }
  }
  paintRafIds.length = 0;
  events.length = 0;
  attemptSeq = 0;
  surfaceState.combined = emptyLane();
  surfaceState.discover = emptyLane();
  surfaceState.pair_up = emptyLane();
  attemptStartedAtById.clear();
  attemptSurfaceById.clear();
  lastSkeletonVisible = null;
  lastTabVisible = null;
  flagOverride = null;
}

function installWindowApi(): void {
  if (!import.meta.env.DEV) return;
  if (typeof globalThis === "undefined") return;
  (
    globalThis as {
      __echoDiscoverLoad?: () => Record<string, unknown>;
    }
  ).__echoDiscoverLoad = () => getDiscoverLoadPresentSummary();
}

installWindowApi();
