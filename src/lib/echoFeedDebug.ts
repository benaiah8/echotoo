/**
 * DEV-only Home Feed / responsiveness diagnostics for Chrome Inspect.
 *
 * Console (dev builds only):
 *   __echoDebug.feed()
 *   __echoDebug.requests()
 *   __echoDebug.events()
 *   __echoDebug.timeline(attemptId?) — stall correlation (relative dtMs)
 *   __echoDebug.reloadScroll() — Home reload scroll ownership (DBG_HOME_RELOAD_SCROLL)
 *   __echoDebug.perf()
 *   __echoDebug.clear()
 *
 * Visual panel (opt-in): localStorage DBG_FEED_PANEL=1
 * Stall timeline events reuse this buffer; no extra network.
 *
 * No production exposure. Snapshots are read-only and must not trigger loads.
 */

import {
  shouldShowProgressiveFeedNoGrowthRetryFooter,
  shouldShowProgressiveFeedPaginationFooter,
} from "./progressiveFeedPaginationFooter";

export const ECHO_FEED_DEBUG_EVENT_LIMIT = 160;
export const ECHO_FEED_PERF_FLAG = "DBG_FEED_PERF";
/** Max retained automatic stall incidents (newest kept). */
export const ECHO_FEED_INCIDENT_LIMIT = 20;
/**
 * Confirm POTENTIALLY_STALLED before recording — filters brief READY↔red flicker
 * during normal lease/expecting handoffs.
 */
export const ECHO_FEED_INCIDENT_CONFIRM_MS = 500;
/** Preceding events cloned into an incident at confirm time (bounded). */
export const ECHO_FEED_INCIDENT_EVENT_SLICE = 30;

const IS_DEV = import.meta.env.DEV;

export type EchoFeedDebugEventType =
  | "feed_mounted"
  | "feed_unmounted"
  | "feed_visibility"
  | "filter_changed"
  | "filter_overlay"
  | "filter_gesture"
  | "soft_refresh_start"
  | "soft_refresh_abandon"
  | "soft_refresh_done"
  | "soft_refresh_timeout"
  | "soft_refresh_skipped"
  | "sentinel_attached"
  | "observer_fire"
  | "observer_rearm"
  | "load_more_requested"
  | "load_more_blocked"
  | "load_more_lease"
  | "load_more_timeout"
  | "page_accepted"
  | "page_rejected"
  /** Alias of page_rejected for stall timelines (preferred name). */
  | "page_discarded"
  | "no_growth_entered"
  /** Empty-display pagination continued without visible growth. */
  | "empty_page_chain"
  /** Home staged presentation (DEV comparison) — chunk lifecycle. */
  /** @deprecated Alias of presentation_chunk_enqueued (state enqueue, not React commit). */
  | "presentation_chunk_committed"
  | "presentation_chunk_enqueued"
  | "presentation_chunk_react_commit"
  /** Double-rAF after layout commit — paint opportunity, not pixel proof. */
  | "presentation_chunk_paint_opportunity"
  | "presentation_complete"
  | "presentation_cancelled"
  | "exhaustion"
  | "footer_changed"
  | "request_queued"
  | "request_started"
  | "request_completed"
  | "request_failed"
  | "request_cancelled"
  /** Load-more RPC / loadItems boundary (preferred stall names). */
  | "feed_request_start"
  | "feed_request_end"
  | "long_task"
  | "tab_transition"
  | "page_append_commit"
  | "page_append_paint"
  | "footer_skeleton"
  /** Preferred stall names for footer skeleton (also see footer_skeleton). */
  | "skeleton_show"
  | "skeleton_hide"
  | "page_media_sample"
  | "app_listener_note"
  /** Home reload-scroll ownership (DBG_HOME_RELOAD_SCROLL). */
  | "home_reload_nav"
  | "home_reload_gate"
  | "home_feed_key_change"
  | "home_scroll_restore_attempt"
  | "home_app_scroll_to"
  | "home_app_scroll_to_settled"
  | "home_scroll_sample"
  | "home_reload_session_end";

/** Stall-timeline event names used for one pagination attempt. */
export const ECHO_FEED_STALL_TIMELINE_TYPES = [
  "observer_fire",
  "load_more_requested",
  "load_more_blocked",
  "load_more_lease",
  "load_more_timeout",
  "feed_request_start",
  "feed_request_end",
  "page_accepted",
  "page_discarded",
  "page_rejected",
  "empty_page_chain",
  "no_growth_entered",
  "presentation_chunk_committed",
  "presentation_chunk_enqueued",
  "presentation_chunk_react_commit",
  "presentation_chunk_paint_opportunity",
  "presentation_complete",
  "presentation_cancelled",
  "skeleton_show",
  "skeleton_hide",
  "footer_skeleton",
  "page_append_commit",
  "page_append_paint",
] as const;

export type EchoFeedStallTimelineEvent = EchoFeedDebugEvent & {
  /** Milliseconds since the first event in the filtered timeline. */
  dtMs: number;
};

export type EchoFeedDebugEvent = {
  t: number;
  type: EchoFeedDebugEventType;
  feedId?: string;
  detail?: Record<string, unknown>;
};

export type EchoFeedDebugSnapshot = {
  feedId: string;
  tabId: string;
  surface: string;
  visible: boolean;
  active: boolean;
  filter: Record<string, unknown> | null;
  hasMore: boolean;
  offset: number;
  loadGeneration: number;
  softRefreshInFlight: boolean;
  inFlightOffsets: string[];
  inFlightOffsetCount: number;
  noGrowthBlocked: boolean;
  emptyDisplayStreak: number;
  expectingPage: boolean;
  isLoadingMore: boolean;
  loadingLeaseOwnerGeneration: number | null;
  sentinelPresent: boolean;
  sentinelNearEnd: boolean;
  observerAttached: boolean;
  lastObserverEventAt: number | null;
  lastRearmAt: number | null;
  footer: string;
  bottomDistancePx: number | null;
  lastPageConsumedOffset: number | null;
  lastPageDeliveredCount: number | null;
  lastBackendCount: number | null;
  lastBackendCountAuthoritative: boolean | null;
  itemsLength: number;
  unavailable?: string[];
};

export type EchoFeedDebugRegistrant = {
  id: string;
  tabId: string;
  surface: string;
  getIsVisible: () => boolean;
  getSnapshot: () => Omit<EchoFeedDebugSnapshot, "active" | "filter">;
};

export type EchoFeedLifecycleStatus =
  | "READY"
  | "NEAR_END"
  | "REQUEST_QUEUED"
  | "LOADING"
  | "RECOVERING"
  | "EXHAUSTED"
  | "POTENTIALLY_STALLED"
  | "HIDDEN"
  | "NO_FEED";

export type EchoFeedDebugIncidentSummary = {
  hasMore: boolean;
  offset: number;
  expectingPage: boolean;
  isLoadingMore: boolean;
  observerAttached: boolean;
  sentinelPresent: boolean;
  sentinelNearEnd: boolean;
  footer: string;
  inFlightOffsetCount: number;
  softRefreshInFlight: boolean;
  noGrowthBlocked: boolean;
  itemsLength: number;
  lastBackendCount: number | null;
  loadGeneration: number;
};

export type EchoFeedDebugIncident = {
  id: string;
  /** ISO wall time when the candidate was first observed. */
  startedAt: string;
  startedPerfMs: number;
  endedAt: string | null;
  durationMs: number | null;
  recovered: boolean;
  status: Extract<EchoFeedLifecycleStatus, "POTENTIALLY_STALLED">;
  reason: string;
  evidence: string[];
  fingerprint: string;
  feedId: string;
  tabId: string;
  surface: string;
  summary: EchoFeedDebugIncidentSummary;
  requestsSummary: {
    executingCount: number;
    queued: number;
    feedRpcInFlightCount: number;
  };
  /** Events immediately preceding confirm (sanitized, bounded). */
  precedingEvents: EchoFeedDebugEvent[];
};

export type EchoFeedDebugBundle = {
  capturedAt: string;
  status: EchoFeedLifecycleStatus;
  statusEvidence: string[];
  active: EchoFeedDebugSnapshot | null;
  feeds: Array<{ feedId: string; tabId: string; visible: boolean; active: boolean }>;
  requests: Record<string, unknown>;
  events: EchoFeedDebugEvent[];
  /** Newest-first automatic stall incidents (bounded). */
  incidents: EchoFeedDebugIncident[];
};

type EchoDebugApi = {
  feed: () => {
    active: EchoFeedDebugSnapshot | null;
    feeds: EchoFeedDebugSnapshot[];
    note: string;
  };
  requests: () => Record<string, unknown>;
  events: (limit?: number) => EchoFeedDebugEvent[];
  /**
   * Stall correlation helper. With attemptId, returns that attempt's events.
   * Without, returns recent stall-timeline events (bounded).
   * Each row includes dtMs relative to the first returned event.
   */
  timeline: (attemptId?: string, limit?: number) => EchoFeedStallTimelineEvent[];
  /** Home reload-scroll ownership session (opt-in DBG_HOME_RELOAD_SCROLL). */
  reloadScroll: () => Record<string, unknown>;
  /** People Discover load→presentation timeline (opt-in DBG_DISCOVER_LOAD_PRESENT). */
  discoverLoad: () => Record<string, unknown>;
  perf: () => Record<string, unknown>;
  clear: () => void;
  help: () => string;
  /** Sanitized clipboard-friendly bundle for the visual panel. */
  bundle: () => EchoFeedDebugBundle;
  /** Bounded automatic stall incident history (newest first). */
  incidents: () => EchoFeedDebugIncident[];
  /**
   * One explicit sample of pane geometry and image categories.
   * Does not include URLs, tokens, or personal identifiers.
   */
  baseline: () => Record<string, unknown>;
};

declare global {
  interface Window {
    __echoDebug?: EchoDebugApi;
  }
}

const registrants = new Map<string, EchoFeedDebugRegistrant>();
const events: EchoFeedDebugEvent[] = [];
let filterContext: Record<string, unknown> | null = null;
let lastFooterByFeed = new Map<string, string>();
let installed = false;
let longTaskObserver: PerformanceObserver | null = null;
let longTasks: Array<{ t: number; durationMs: number }> = [];
let filterOverlayOpenAt: number | null = null;
let lastFilterOverlayMs: number | null = null;
let appListenerNotes = 0;

type EchoFeedDebugListener = () => void;
const listeners = new Set<EchoFeedDebugListener>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
/** Coalesce UI notifications — avoid React updates per scroll/IO burst. */
const NOTIFY_COALESCE_MS = 120;

const incidents: EchoFeedDebugIncident[] = [];
let incidentSeq = 0;
/** Monotonic load-more attempt ids for stall correlation (DEV only). */
let loadAttemptSeq = 0;
type IncidentCandidate = {
  fingerprint: string;
  feedId: string;
  firstSeenPerfMs: number;
  firstSeenIso: string;
  timer: ReturnType<typeof setTimeout>;
};
let incidentCandidate: IncidentCandidate | null = null;
/** Open (unrecovered) incident fingerprint, if any. */
let openIncidentFingerprint: string | null = null;

/**
 * Phase 3A: last derived lifecycle status for collapsed FD badge.
 * Updated when incidents are evaluated / full bundles built — no extra layout reads.
 */
let lastLifecycleStatus: EchoFeedLifecycleStatus = "NO_FEED";

/** Pending page-append timing per feed (cleared on unmount / generation bump). */
const pendingPageAppendByFeed = new Map<
  string,
  {
    acceptedAt: number;
    delivered: number;
    loadGeneration: number;
    offset: number;
    prevItemsLength: number;
    attemptId?: string;
  }
>();
const skeletonShownAtByFeed = new Map<string, number>();
/** attemptId retained between append commit and paint opportunity. */
const pendingPaintAttemptByFeed = new Map<string, string>();

/** Test override for confirmation delay (ms). null = default. */
let incidentConfirmMsOverride: number | null = null;

export function __setEchoFeedIncidentConfirmMsForTests(
  ms: number | null
): void {
  incidentConfirmMsOverride = ms;
}

function incidentConfirmMs(): number {
  return incidentConfirmMsOverride ?? ECHO_FEED_INCIDENT_CONFIRM_MS;
}

/** Test override for IS_DEV gate. null = use import.meta.env.DEV */
let devOverride: boolean | null = null;

function now(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function enabled(): boolean {
  if (devOverride != null) return devOverride;
  return IS_DEV;
}

export function __setEchoFeedDebugDevForTests(on: boolean | null): void {
  devOverride = on;
}

/** Sanitize request / dedupe keys — drop viewer ids, queries, raw tags. */
export function sanitizeEchoDebugKey(raw: string): string {
  if (!raw) return "(empty)";
  let s = String(raw);
  // Strip UUID-like segments
  s = s.replace(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    "[id]"
  );
  // Collapse query-like tails
  s = s.replace(/\?[^:]*/g, "?[redacted]");
  // Replace long comma-joined tag lists with counts
  s = s.replace(/:([^:]*?,[^:]*?):/g, (_m, inner: string) => {
    const parts = String(inner).split(",").filter(Boolean);
    if (parts.length >= 2) return `:[tags:${parts.length}]:`;
    return `:${inner}:`;
  });
  // Guest/user markers stay as guest/[viewer]
  s = s.replace(/:guest:/g, ":guest:");
  if (s.length > 160) s = `${s.slice(0, 140)}…`;
  return s;
}

export function sanitizeEchoFilterIdentity(input: {
  type?: string | null;
  dateMode?: string | null;
  occursOnPresent?: boolean;
  rangePresent?: boolean;
  friendsOnly?: boolean;
  tagCount?: number;
  searchActive?: boolean;
  interestKeyPresent?: boolean;
  surface?: string | null;
}): Record<string, unknown> {
  return {
    surface: input.surface ?? "unknown",
    type: input.type ?? "all",
    dateMode: input.dateMode ?? "none",
    occursOnPresent: Boolean(input.occursOnPresent),
    rangePresent: Boolean(input.rangePresent),
    friendsOnly: Boolean(input.friendsOnly),
    tagCount: typeof input.tagCount === "number" ? input.tagCount : 0,
    searchActive: Boolean(input.searchActive),
    interestKeyPresent: Boolean(input.interestKeyPresent),
  };
}

function scheduleListenersNotify(): void {
  if (!enabled()) return;
  if (notifyTimer != null) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    // Evaluate incidents on the same coalesced boundary as UI updates.
    try {
      evaluateEchoFeedIncidents();
    } catch {
      /* never break debug notify */
    }
    listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* ignore listener errors */
      }
    });
  }, NOTIFY_COALESCE_MS);
}

function pushEvent(
  type: EchoFeedDebugEventType,
  detail?: Record<string, unknown>,
  feedId?: string
): void {
  if (!enabled()) return;
  events.push({
    t: now(),
    type,
    feedId,
    detail: detail ? sanitizeDetail(detail) : undefined,
  });
  while (events.length > ECHO_FEED_DEBUG_EVENT_LIMIT) {
    events.shift();
  }
  scheduleListenersNotify();
}

/**
 * DEV-only: subscribe to coalesced debug updates (events / registrant changes).
 * Does not poll. Cleanup by calling the returned unsubscribe.
 */
export function subscribeEchoFeedDebug(listener: EchoFeedDebugListener): () => void {
  if (!enabled()) return () => {};
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sanitizeDetail(
  detail: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (/token|password|secret|authorization|email|apikey|api_key/i.test(k)) {
      out[k] = "[redacted]";
      continue;
    }
    if (typeof v === "string" && /https?:|user_|eyJ/.test(v)) {
      out[k] = sanitizeEchoDebugKey(v);
      continue;
    }
    if (k === "key" || k === "dedupeKey" || k.endsWith("Key")) {
      out[k] = typeof v === "string" ? sanitizeEchoDebugKey(v) : v;
      continue;
    }
    out[k] = v;
  }
  return out;
}

export function echoDebugNote(
  type: EchoFeedDebugEventType,
  detail?: Record<string, unknown>,
  feedId?: string
): void {
  pushEvent(type, detail, feedId);
}

/**
 * Allocate a short correlation id for one load-more attempt (DEV only).
 * Returns empty string when diagnostics are disabled — callers may still
 * pass it; pushEvent no-ops when disabled.
 */
export function allocateEchoFeedLoadAttemptId(): string {
  if (!enabled()) return "";
  loadAttemptSeq += 1;
  return `lm-${loadAttemptSeq}`;
}

function isStallTimelineType(type: string): boolean {
  return (ECHO_FEED_STALL_TIMELINE_TYPES as readonly string[]).includes(type);
}

/**
 * Build a relative-time stall timeline. Read-only; does not trigger loads.
 */
export function getEchoFeedStallTimeline(
  attemptId?: string,
  limit = 80
): EchoFeedStallTimelineEvent[] {
  if (!enabled()) return [];
  const n = Math.max(1, Math.min(ECHO_FEED_DEBUG_EVENT_LIMIT, limit));
  let filtered: EchoFeedDebugEvent[];
  if (attemptId) {
    filtered = events.filter((e) => {
      const id = e.detail?.attemptId;
      const parent = e.detail?.parentAttemptId;
      return id === attemptId || parent === attemptId;
    });
  } else {
    filtered = events.filter((e) => isStallTimelineType(e.type));
  }
  const slice = filtered.slice(-n);
  if (slice.length === 0) return [];
  const t0 = slice[0].t;
  return slice.map((e) => ({
    ...e,
    detail: e.detail ? { ...e.detail } : undefined,
    dtMs: Math.max(0, Math.round(e.t - t0)),
  }));
}

export function echoDebugSetFilterContext(
  ctx: Record<string, unknown> | null
): void {
  if (!enabled()) return;
  filterContext = ctx;
  pushEvent("filter_changed", ctx ?? { cleared: true });
}

export function echoDebugNoteFilterOverlay(open: boolean): void {
  if (!enabled()) return;
  if (open) {
    filterOverlayOpenAt = now();
    pushEvent("filter_overlay", { open: true });
    pushEvent("filter_gesture", { phase: "overlay_committed" });
    return;
  }
  const opened = filterOverlayOpenAt;
  filterOverlayOpenAt = null;
  const elapsedMs = opened != null ? Math.round(now() - opened) : null;
  lastFilterOverlayMs = elapsedMs;
  pushEvent("filter_overlay", { open: false, openDurationMs: elapsedMs });
  pushEvent("filter_gesture", {
    phase: "overlay_closed",
    openDurationMs: elapsedMs,
  });
}

/**
 * F4: Home Filters gesture / open-close intent (DEV only).
 * No coordinates, PII, or raw event objects.
 */
export function echoDebugNoteFilterGesture(
  detail: Record<string, unknown>
): void {
  if (!enabled()) return;
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail)) {
    if (value === undefined) continue;
    // Drop anything that looks like a coordinate / identity payload.
    if (
      key === "x" ||
      key === "y" ||
      key === "clientX" ||
      key === "clientY" ||
      key === "pageX" ||
      key === "pageY" ||
      key === "pointerId"
    ) {
      continue;
    }
    sanitized[key] = value;
  }
  pushEvent("filter_gesture", sanitized);
}

/** Phase 3A: tab transition phases (from tabTransitionDebug bridge). */
export function echoDebugNoteTabTransition(
  detail: Record<string, unknown>
): void {
  pushEvent("tab_transition", detail);
}

/**
 * Phase 3A: mark that a page was accepted and cards are about to append.
 * Cleared on unmount / generation change / commit.
 */
export function echoDebugNotePageAppendPending(
  feedId: string,
  detail: {
    delivered: number;
    loadGeneration: number;
    offset: number;
    prevItemsLength: number;
    attemptId?: string;
  }
): void {
  if (!enabled()) return;
  pendingPageAppendByFeed.set(feedId, {
    acceptedAt: now(),
    delivered: detail.delivered,
    loadGeneration: detail.loadGeneration,
    offset: detail.offset,
    prevItemsLength: detail.prevItemsLength,
    attemptId: detail.attemptId,
  });
}

export function echoDebugClearPageAppendPending(
  feedId: string,
  loadGeneration?: number
): void {
  const pending = pendingPageAppendByFeed.get(feedId);
  if (!pending) {
    pendingPaintAttemptByFeed.delete(feedId);
    return;
  }
  if (
    loadGeneration != null &&
    pending.loadGeneration !== loadGeneration
  ) {
    return;
  }
  pendingPageAppendByFeed.delete(feedId);
  pendingPaintAttemptByFeed.delete(feedId);
}

/**
 * Phase 3A: first layout after append — call from useLayoutEffect when items grow.
 */
export function echoDebugNotePageAppendCommit(
  feedId: string,
  detail: {
    itemsLength: number;
    loadGeneration: number;
  }
): boolean {
  if (!enabled()) return false;
  const pending = pendingPageAppendByFeed.get(feedId);
  if (!pending) return false;
  if (pending.loadGeneration !== detail.loadGeneration) {
    pendingPageAppendByFeed.delete(feedId);
    return false;
  }
  if (detail.itemsLength <= pending.prevItemsLength) return false;
  const t = now();
  const appendedCount = detail.itemsLength - pending.prevItemsLength;
  pushEvent(
    "page_append_commit",
    {
      offset: pending.offset,
      delivered: pending.delivered,
      appendedCount,
      mountedRows: detail.itemsLength,
      acceptToCommitMs: Math.round(t - pending.acceptedAt),
      loadGeneration: pending.loadGeneration,
      ...(pending.attemptId ? { attemptId: pending.attemptId } : {}),
    },
    feedId
  );
  if (pending.attemptId) {
    pendingPaintAttemptByFeed.set(feedId, pending.attemptId);
  } else {
    pendingPaintAttemptByFeed.delete(feedId);
  }
  pendingPageAppendByFeed.delete(feedId);
  return true;
}

export function echoDebugNotePageAppendPaint(
  feedId: string,
  detail: Record<string, unknown>
): void {
  const attemptId = pendingPaintAttemptByFeed.get(feedId);
  pendingPaintAttemptByFeed.delete(feedId);
  pushEvent(
    "page_append_paint",
    {
      ...detail,
      ...(attemptId ? { attemptId } : {}),
    },
    feedId
  );
}

/**
 * Phase 3A: footer skeleton shown/hidden with duration.
 * Emits preferred stall names (`skeleton_show` / `skeleton_hide`) and keeps
 * `footer_skeleton` for older panel/tests that key on phase.
 */
export function echoDebugNoteFooterSkeleton(
  feedId: string,
  shown: boolean
): void {
  if (!enabled()) return;
  if (shown) {
    if (skeletonShownAtByFeed.has(feedId)) return;
    skeletonShownAtByFeed.set(feedId, now());
    pushEvent("skeleton_show", { phase: "shown" }, feedId);
    pushEvent("footer_skeleton", { phase: "shown" }, feedId);
    return;
  }
  const shownAt = skeletonShownAtByFeed.get(feedId);
  if (shownAt == null) return;
  skeletonShownAtByFeed.delete(feedId);
  const detail = {
    phase: "hidden" as const,
    visibleMs: Math.round(now() - shownAt),
  };
  pushEvent("skeleton_hide", detail, feedId);
  pushEvent("footer_skeleton", detail, feedId);
}

/** One-shot media sample for first appended card (DEV). */
export function echoDebugNotePageMediaSample(
  feedId: string,
  detail: Record<string, unknown>
): void {
  pushEvent("page_media_sample", detail, feedId);
}

export function echoDebugNoteAppListener(kind: string): void {
  if (!enabled()) return;
  appListenerNotes += 1;
  pushEvent("app_listener_note", {
    kind,
    cumulativeNotes: appListenerNotes,
  });
}

export function registerEchoFeedDebug(
  registrant: EchoFeedDebugRegistrant
): () => void {
  if (!enabled()) return () => {};
  registrants.set(registrant.id, registrant);
  pushEvent("feed_mounted", { tabId: registrant.tabId, surface: registrant.surface }, registrant.id);
  return () => {
    registrants.delete(registrant.id);
    lastFooterByFeed.delete(registrant.id);
    pendingPageAppendByFeed.delete(registrant.id);
    pendingPaintAttemptByFeed.delete(registrant.id);
    skeletonShownAtByFeed.delete(registrant.id);
    pushEvent("feed_unmounted", { tabId: registrant.tabId }, registrant.id);
  };
}

export function echoDebugNoteFooter(
  feedId: string,
  footer: string
): void {
  if (!enabled()) return;
  const prev = lastFooterByFeed.get(feedId);
  if (prev === footer) return;
  lastFooterByFeed.set(feedId, footer);
  pushEvent("footer_changed", { from: prev ?? null, to: footer }, feedId);
}

function pickActiveId(): string | null {
  const list = Array.from(registrants.values());
  if (list.length === 0) return null;
  const visible = list.filter((r) => {
    try {
      return r.getIsVisible();
    } catch {
      return false;
    }
  });
  const pool = visible.length > 0 ? visible : list;
  // Prefer home tab when multiple visible.
  const home = pool.find((r) => r.tabId === "home" || r.surface === "home");
  return (home ?? pool[pool.length - 1]).id;
}

function buildSnapshots(): EchoFeedDebugSnapshot[] {
  const activeId = pickActiveId();
  return Array.from(registrants.values()).map((r) => {
    let base: Omit<EchoFeedDebugSnapshot, "active" | "filter">;
    try {
      base = r.getSnapshot();
    } catch {
      base = {
        feedId: r.id,
        tabId: r.tabId,
        surface: r.surface,
        visible: false,
        hasMore: false,
        offset: 0,
        loadGeneration: 0,
        softRefreshInFlight: false,
        inFlightOffsets: [],
        inFlightOffsetCount: 0,
        noGrowthBlocked: false,
        emptyDisplayStreak: 0,
        expectingPage: false,
        isLoadingMore: false,
        loadingLeaseOwnerGeneration: null,
        sentinelPresent: false,
        sentinelNearEnd: false,
        observerAttached: false,
        lastObserverEventAt: null,
        lastRearmAt: null,
        footer: "unavailable",
        bottomDistancePx: null,
        lastPageConsumedOffset: null,
        lastPageDeliveredCount: null,
        lastBackendCount: null,
        lastBackendCountAuthoritative: null,
        itemsLength: 0,
        unavailable: ["snapshot_threw"],
      };
    }
    return {
      ...base,
      active: r.id === activeId,
      filter: filterContext,
    };
  });
}

function countQueuedRequests(requests: Record<string, unknown>): number {
  const rm = requests.requestManager as
    | {
        queued?: { high?: number; medium?: number; low?: number };
        queuedHigh?: number;
        queuedMedium?: number;
        queuedLow?: number;
      }
    | undefined;
  if (!rm) return 0;
  if (rm.queued) {
    return (rm.queued.high ?? 0) + (rm.queued.medium ?? 0) + (rm.queued.low ?? 0);
  }
  return (rm.queuedHigh ?? 0) + (rm.queuedMedium ?? 0) + (rm.queuedLow ?? 0);
}

function countExecutingRequests(requests: Record<string, unknown>): number {
  const rm = requests.requestManager as
    | { executingCount?: number }
    | undefined;
  const feedRpc = typeof requests.feedRpcInFlightCount === "number"
    ? requests.feedRpcInFlightCount
    : 0;
  return Math.max(rm?.executingCount ?? 0, feedRpc);
}

/**
 * Derive a single lifecycle status from measured feed + request snapshots.
 * Never labels queued work as executing.
 */
export function deriveEchoFeedLifecycleStatus(
  active: EchoFeedDebugSnapshot | null,
  requests: Record<string, unknown>
): { status: EchoFeedLifecycleStatus; evidence: string[] } {
  const evidence: string[] = [];
  if (!active) {
    return { status: "NO_FEED", evidence: ["No active ProgressiveFeed registrant"] };
  }
  if (!active.visible) {
    evidence.push("Feed not visible");
    return { status: "HIDDEN", evidence };
  }
  if (!active.hasMore) {
    evidence.push("hasMore=false");
    return { status: "EXHAUSTED", evidence };
  }

  const executing = countExecutingRequests(requests);
  const queued = countQueuedRequests(requests);
  const lease = active.loadingLeaseOwnerGeneration != null;
  const inFlightLocal = active.inFlightOffsetCount > 0;

  if (active.softRefreshInFlight) {
    evidence.push("softRefreshInFlight");
    return { status: "RECOVERING", evidence };
  }
  if (active.noGrowthBlocked) {
    evidence.push("noGrowthBlocked — manual Load more required");
    return { status: "RECOVERING", evidence };
  }
  if (executing > 0 || lease || inFlightLocal || active.isLoadingMore) {
    if (executing > 0) evidence.push(`executingCount=${executing}`);
    if (lease) evidence.push(`leaseGen=${active.loadingLeaseOwnerGeneration}`);
    if (inFlightLocal) evidence.push(`inFlightOffsets=${active.inFlightOffsetCount}`);
    if (active.isLoadingMore) evidence.push("isLoadingMore");
    return { status: "LOADING", evidence };
  }
  if (queued > 0) {
    evidence.push(`queued=${queued} (not yet executing)`);
    return { status: "REQUEST_QUEUED", evidence };
  }

  // Potentially stalled: expecting without any known owner of next work.
  if (
    active.expectingPage &&
    !lease &&
    !inFlightLocal &&
    !active.isLoadingMore &&
    executing === 0 &&
    queued === 0
  ) {
    evidence.push("expectingPage without lease/inFlight/executing/queued");
    if (!active.observerAttached) evidence.push("observerAttached=false");
    if (!active.sentinelPresent) evidence.push("sentinel missing");
    return { status: "POTENTIALLY_STALLED", evidence };
  }

  if (active.sentinelNearEnd && active.hasMore) {
    evidence.push("sentinelNearEnd");
    if (!active.observerAttached) {
      evidence.push("observerAttached=false (confirmed risk)");
      return { status: "POTENTIALLY_STALLED", evidence };
    }
    return { status: "NEAR_END", evidence };
  }

  evidence.push("idle with hasMore");
  return { status: "READY", evidence };
}

function incidentFingerprint(
  feedId: string,
  evidence: string[]
): string {
  return `${feedId}|${evidence.slice().sort().join("|")}`;
}

function clearIncidentCandidate(): void {
  if (!incidentCandidate) return;
  clearTimeout(incidentCandidate.timer);
  incidentCandidate = null;
}

function buildIncidentSummary(
  active: EchoFeedDebugSnapshot
): EchoFeedDebugIncidentSummary {
  return {
    hasMore: active.hasMore,
    offset: active.offset,
    expectingPage: active.expectingPage,
    isLoadingMore: active.isLoadingMore,
    observerAttached: active.observerAttached,
    sentinelPresent: active.sentinelPresent,
    sentinelNearEnd: active.sentinelNearEnd,
    footer: active.footer,
    inFlightOffsetCount: active.inFlightOffsetCount,
    softRefreshInFlight: active.softRefreshInFlight,
    noGrowthBlocked: active.noGrowthBlocked,
    itemsLength: active.itemsLength,
    lastBackendCount: active.lastBackendCount,
    loadGeneration: active.loadGeneration,
  };
}

function confirmIncidentFromCandidate(
  candidate: IncidentCandidate,
  active: EchoFeedDebugSnapshot,
  evidence: string[],
  requests: Record<string, unknown>
): void {
  // Re-check still stalled at confirm time.
  const { status, evidence: freshEvidence } = deriveEchoFeedLifecycleStatus(
    active,
    requests
  );
  if (status !== "POTENTIALLY_STALLED") {
    return;
  }
  const fp = incidentFingerprint(active.feedId, freshEvidence);
  if (openIncidentFingerprint === fp) {
    return;
  }
  // Same continuous condition already open under prior fingerprint match.
  if (
    openIncidentFingerprint != null &&
    openIncidentFingerprint.startsWith(`${active.feedId}|`) &&
    incidents[0] &&
    !incidents[0].recovered &&
    incidents[0].feedId === active.feedId
  ) {
    // Refresh open incident evidence only — do not duplicate.
    incidents[0].evidence = freshEvidence;
    incidents[0].summary = buildIncidentSummary(active);
    return;
  }

  incidentSeq += 1;
  const incident: EchoFeedDebugIncident = {
    id: `inc-${incidentSeq}`,
    startedAt: candidate.firstSeenIso,
    startedPerfMs: candidate.firstSeenPerfMs,
    endedAt: null,
    durationMs: null,
    recovered: false,
    status: "POTENTIALLY_STALLED",
    reason: freshEvidence[0] ?? evidence[0] ?? "potentially_stalled",
    evidence: freshEvidence.length ? freshEvidence : evidence,
    fingerprint: fp,
    feedId: active.feedId,
    tabId: active.tabId,
    surface: active.surface,
    summary: buildIncidentSummary(active),
    requestsSummary: {
      executingCount: countExecutingRequests(requests),
      queued: countQueuedRequests(requests),
      feedRpcInFlightCount:
        typeof requests.feedRpcInFlightCount === "number"
          ? requests.feedRpcInFlightCount
          : 0,
    },
    precedingEvents: events.slice(-ECHO_FEED_INCIDENT_EVENT_SLICE).map((e) => ({
      ...e,
      detail: e.detail ? { ...e.detail } : undefined,
    })),
  };
  incidents.unshift(incident);
  while (incidents.length > ECHO_FEED_INCIDENT_LIMIT) {
    incidents.pop();
  }
  openIncidentFingerprint = fp;
  scheduleListenersNotify();
}

/**
 * Event-driven incident evaluator. Call from coalesced notify only.
 * Brief POTENTIALLY_STALLED flicker (< confirm ms) does not record.
 */
export function evaluateEchoFeedIncidents(): void {
  if (!enabled()) return;
  const feeds = buildSnapshots();
  const active = feeds.find((f) => f.active) ?? null;
  const requests = snapshotRequests();
  const { status, evidence } = deriveEchoFeedLifecycleStatus(active, requests);
  lastLifecycleStatus = status;

  if (
    status !== "POTENTIALLY_STALLED" ||
    !active ||
    !active.visible
  ) {
    clearIncidentCandidate();
    if (openIncidentFingerprint != null) {
      const open = incidents.find(
        (i) => i.fingerprint === openIncidentFingerprint && !i.recovered
      );
      if (open) {
        const endPerf = now();
        open.recovered = true;
        open.endedAt = new Date().toISOString();
        open.durationMs = Math.max(0, Math.round(endPerf - open.startedPerfMs));
      }
      openIncidentFingerprint = null;
    }
    return;
  }

  const fp = incidentFingerprint(active.feedId, evidence);

  // Already have an open incident for this continuous condition.
  if (openIncidentFingerprint === fp) {
    clearIncidentCandidate();
    return;
  }

  // Ongoing open incident for same feed — treat as continuation, refresh only.
  if (
    openIncidentFingerprint != null &&
    openIncidentFingerprint.startsWith(`${active.feedId}|`)
  ) {
    const open = incidents.find(
      (i) => i.fingerprint === openIncidentFingerprint && !i.recovered
    );
    if (open) {
      open.fingerprint = fp;
      open.evidence = evidence;
      open.reason = evidence[0] ?? open.reason;
      open.summary = buildIncidentSummary(active);
      openIncidentFingerprint = fp;
    }
    clearIncidentCandidate();
    return;
  }

  if (incidentCandidate && incidentCandidate.fingerprint === fp) {
    return; // confirmation timer already running
  }

  clearIncidentCandidate();
  const firstSeenPerfMs = now();
  const firstSeenIso = new Date().toISOString();
  const feedId = active.feedId;
  const timer = setTimeout(() => {
    incidentCandidate = null;
    if (!enabled()) return;
    const feedsNow = buildSnapshots();
    const activeNow = feedsNow.find((f) => f.active) ?? null;
    if (!activeNow || activeNow.feedId !== feedId || !activeNow.visible) return;
    const requestsNow = snapshotRequests();
    confirmIncidentFromCandidate(
      {
        fingerprint: fp,
        feedId,
        firstSeenPerfMs,
        firstSeenIso,
        timer: 0 as unknown as ReturnType<typeof setTimeout>,
      },
      activeNow,
      evidence,
      requestsNow
    );
  }, incidentConfirmMs());

  incidentCandidate = {
    fingerprint: fp,
    feedId,
    firstSeenPerfMs,
    firstSeenIso,
    timer,
  };
}

export function getEchoFeedDebugIncidents(): EchoFeedDebugIncident[] {
  return incidents.slice();
}

/**
 * Phase 3A: cheap status for collapsed FD launcher.
 * Uses last evaluator/bundle result — does not call getSnapshot / layout reads.
 */
export function getEchoFeedDebugStatusLight(): {
  status: EchoFeedLifecycleStatus;
  incidentCount: number;
} {
  return {
    status: lastLifecycleStatus,
    incidentCount: incidents.length,
  };
}

/** Long tasks overlapping [startMs, endMs] (perf timeline). */
export function getEchoFeedLongTasksOverlapping(
  startMs: number,
  endMs: number
): Array<{ t: number; durationMs: number }> {
  if (!enabled()) return [];
  return longTasks.filter((lt) => lt.t + lt.durationMs >= startMs && lt.t <= endMs);
}

export function getEchoFeedDebugBundle(eventLimit = 60): EchoFeedDebugBundle {
  const feeds = enabled() ? buildSnapshots() : [];
  const active = feeds.find((f) => f.active) ?? null;
  const requests = enabled() ? snapshotRequests() : {};
  const { status, evidence } = deriveEchoFeedLifecycleStatus(active, requests);
  lastLifecycleStatus = status;
  return {
    capturedAt: new Date().toISOString(),
    status,
    statusEvidence: evidence,
    active,
    feeds: feeds.map((f) => ({
      feedId: f.feedId,
      tabId: f.tabId,
      visible: f.visible,
      active: f.active,
    })),
    requests,
    events: enabled() ? events.slice(-Math.max(1, Math.min(ECHO_FEED_DEBUG_EVENT_LIMIT, eventLimit))) : [],
    incidents: enabled() ? incidents.slice() : [],
  };
}

export function computeEchoFeedFooterState(options: {
  hasMore: boolean;
  isVisible: boolean;
  isLoadingMore: boolean;
  expectingPage: boolean;
  noGrowthBlocked: boolean;
  itemsLength: number;
}): string {
  if (
    shouldShowProgressiveFeedNoGrowthRetryFooter({
      hasMore: options.hasMore,
      isVisible: options.isVisible,
      noGrowthBlocked: options.noGrowthBlocked,
      itemsLength: options.itemsLength,
    })
  ) {
    return "no-growth-retry";
  }
  const show = shouldShowProgressiveFeedPaginationFooter({
    hasMore: options.hasMore,
    isVisible: options.isVisible,
    loadMoreInFlight: options.isLoadingMore,
    expectingPage: options.expectingPage,
    noGrowthBlocked: options.noGrowthBlocked,
  });
  if (!show) {
    if (!options.hasMore) return "exhausted-or-hidden";
    return "none";
  }
  return options.isLoadingMore ? "in-flight" : "expecting";
}

type RequestDebugProvider = () => Record<string, unknown>;
let requestDebugProvider: RequestDebugProvider | null = null;
let feedRpcDebugProvider: (() => string[]) | null = null;

export function setEchoRequestDebugProvider(fn: RequestDebugProvider | null): void {
  requestDebugProvider = fn;
}

export function setEchoFeedRpcDebugProvider(fn: (() => string[]) | null): void {
  feedRpcDebugProvider = fn;
}

function snapshotRequests(): Record<string, unknown> {
  const rm = requestDebugProvider ? requestDebugProvider() : { unavailable: "requestManager provider not set" };
  const feedKeys = feedRpcDebugProvider
    ? feedRpcDebugProvider().map(sanitizeEchoDebugKey)
    : [];
  return {
    requestManager: rm,
    feedRpcInFlightKeys: feedKeys,
    feedRpcInFlightCount: feedKeys.length,
    note:
      "Tracked pending browser fetches may be 0 while Supabase/requestManager still owns work.",
  };
}

function isPerfFlagOn(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(ECHO_FEED_PERF_FLAG) === "1"
    );
  } catch {
    return false;
  }
}

function ensureLongTaskObserver(): void {
  if (!enabled()) return;
  if (longTaskObserver) return;
  if (typeof PerformanceObserver === "undefined") return;
  try {
    longTaskObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const durationMs = Math.round(entry.duration);
        if (durationMs < 50) continue;
        longTasks.push({ t: now(), durationMs });
        if (longTasks.length > 40) longTasks.shift();
        pushEvent("long_task", { durationMs });
      }
    });
    longTaskObserver.observe({ entryTypes: ["longtask"] as string[] });
  } catch {
    longTaskObserver = null;
  }
}

function stopLongTaskObserver(): void {
  if (longTaskObserver) {
    try {
      longTaskObserver.disconnect();
    } catch {
      /* ignore */
    }
    longTaskObserver = null;
  }
}

function snapshotPerf(): Record<string, unknown> {
  if (isPerfFlagOn() || enabled()) {
    ensureLongTaskObserver();
  }
  return {
    longTaskObserverActive: Boolean(longTaskObserver),
    enableHint: `localStorage.setItem('${ECHO_FEED_PERF_FLAG}','1') then reload, or call __echoDebug.perf()`,
    recentLongTasksMs: longTasks.slice(-15),
    lastFilterOverlayOpenMs: lastFilterOverlayMs,
    appListenerNotes,
    capacitorListenerNote:
      "Capacitor App.addListener/removeListener console lines are not proof of a leak; correlate with app_listener_note events and mount/unmount.",
    tabTransition:
      "localStorage DBG_TAB_TRANSITION=1 — marks also appear as tab_transition in __echoDebug.events().",
  };
}

function clearAll(): void {
  events.length = 0;
  longTasks = [];
  lastFooterByFeed.clear();
  pendingPageAppendByFeed.clear();
  pendingPaintAttemptByFeed.clear();
  skeletonShownAtByFeed.clear();
  filterOverlayOpenAt = null;
  lastFilterOverlayMs = null;
  lastLifecycleStatus = "NO_FEED";
  // Keep recorded incidents across event clear so brief stalls remain copyable.
  scheduleListenersNotify();
}

function buildApi(): EchoDebugApi {
  return {
    feed: () => {
      const feeds = buildSnapshots();
      const active = feeds.find((f) => f.active) ?? null;
      return {
        active,
        feeds,
        note:
          active == null
            ? "No ProgressiveFeed instances registered."
            : `Active feedId=${active.feedId} tabId=${active.tabId} footer=${active.footer}`,
      };
    },
    requests: () => snapshotRequests(),
    events: (limit = 80) => {
      const n = Math.max(1, Math.min(ECHO_FEED_DEBUG_EVENT_LIMIT, limit));
      return events.slice(-n);
    },
    timeline: (attemptId?: string, limit = 80) =>
      getEchoFeedStallTimeline(attemptId, limit),
    reloadScroll: () => {
      try {
        // Lazy import cycle avoidance: call through global hook set by the module.
        const api = (
          globalThis as {
            __echoHomeReloadScrollSummary?: () => Record<string, unknown>;
          }
        ).__echoHomeReloadScrollSummary;
        if (typeof api === "function") {
          return api();
        }
      } catch {
        /* ignore */
      }
      return {
        note: "Home reload-scroll debug inactive. Set localStorage DBG_HOME_RELOAD_SCROLL=1 and reload.",
        timeline: [],
        interpretation: [],
        feedEvents: [],
      };
    },
    discoverLoad: () => {
      try {
        const api = (
          globalThis as {
            __echoDiscoverLoad?: () => Record<string, unknown>;
          }
        ).__echoDiscoverLoad;
        if (typeof api === "function") {
          return api();
        }
      } catch {
        /* ignore */
      }
      return {
        note: "Discover load-present debug inactive. Set localStorage DBG_DISCOVER_LOAD_PRESENT=1 and reload.",
        timeline: [],
        attempts: [],
        interpretation: [],
      };
    },
    perf: () => snapshotPerf(),
    clear: () => {
      clearAll();
      return;
    },
    bundle: () => getEchoFeedDebugBundle(),
    incidents: () => getEchoFeedDebugIncidents(),
    baseline: () => collectEchoPresentationBaseline(),
    help: () =>
      [
        "__echoDebug.feed() — active ProgressiveFeed snapshot",
        "__echoDebug.requests() — requestManager + feedRpcInFlight (sanitized)",
        "__echoDebug.events() — bounded events (filter_gesture, tab_transition, page_append_*, footer_skeleton)",
        "__echoDebug.timeline(attemptId?) — stall correlation with relative dtMs",
        "__echoDebug.reloadScroll() — Home reload scroll ownership timeline",
        "__echoDebug.discoverLoad() — People Discover request→presentation timeline",
        "__echoDebug.perf() — long tasks / filter overlay timing",
        "__echoDebug.bundle() — sanitized panel snapshot (+ incidents)",
        "__echoDebug.incidents() — automatic stall incident history",
        "__echoDebug.baseline() — one pane, People, and image-category sample (no URLs)",
        "__echoDebug.clear() — clear event/perf buffers (keeps incidents)",
        `Opt-in longtask buffer: localStorage ${ECHO_FEED_PERF_FLAG}=1`,
        "Visual panel (hidden by default): localStorage DBG_FEED_PANEL=1 then reload",
        "Stall timeline: correlate observer_fire → lease → feed_request_* → page_* via detail.attemptId",
        "Home staged present: ON by default (prod+DEV). Rollback: VITE_HOME_STAGED_PRESENT=false then rebuild. Chunk diagnostics remain DEV-only.",
        "Combined RPC: ON by default. Rollback: VITE_PEOPLE_COMBINED_DISCOVER_RPC=false then rebuild.",
        "Discover/Combined staged present: ON by default. Rollback: VITE_DISCOVER_STAGED_PRESENT=false or VITE_COMBINED_STAGED_PRESENT=false then rebuild.",
        "Home reload scroll (DEV): localStorage DBG_HOME_RELOAD_SCROLL=1 then reload → __echoDebug.reloadScroll()",
        "Discover load present (DEV): localStorage DBG_DISCOVER_LOAD_PRESENT=1 then reload → __echoDebug.discoverLoad()",
      ].join("\n"),
  };
}

function imageHostBucket(src: string): string {
  if (!src) return "empty";
  if (src.startsWith("data:")) return "data";
  if (src.startsWith("blob:") || src.startsWith("capacitor:") || src.startsWith("file:")) {
    return "local";
  }
  try {
    const url = new URL(src, window.location.href);
    const host = url.hostname;
    if (host.includes("googleusercontent") || host.includes("ggpht")) return "google";
    if (host.includes("supabase")) return "storage";
    if (host.includes("cloudinary")) return "cloudinary";
    if (host.includes("b-cdn.net")) return "media-cdn";
    if (host === window.location.hostname) return "app-origin";
    return "other";
  } catch {
    return "unparsed";
  }
}

function paneMetrics(el: HTMLElement | null): Record<string, number | null> {
  if (!el) {
    return { scrollTop: null, clientHeight: null, scrollHeight: null, remaining: null };
  }
  return {
    scrollTop: Math.round(el.scrollTop),
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
    remaining: Math.round(el.scrollHeight - el.scrollTop - el.clientHeight),
  };
}

/**
 * One-shot presentation sample. Called only from __echoDebug.baseline().
 * Host categories stay. Image URLs do not.
 */
export function collectEchoPresentationBaseline(): Record<string, unknown> {
  const home = document.querySelector('[data-tab="home"]');
  const homeEl = home instanceof HTMLElement ? home : null;
  const sentinel = homeEl?.querySelector('[data-pf-sentinel="1"]');
  const sentinelEl = sentinel instanceof HTMLElement ? sentinel : null;
  let sentinelBelowPane: number | null = null;
  if (homeEl && sentinelEl) {
    sentinelBelowPane = Math.round(
      sentinelEl.getBoundingClientRect().top - homeEl.getBoundingClientRect().bottom
    );
  }
  const peoplePane = document.querySelector('[data-tab="people"]');
  const peopleList = document.querySelector('[data-people-feed-list="true"]');
  const listEl = peopleList instanceof HTMLElement ? peopleList : null;
  const counts: Record<string, number> = {};
  const root = homeEl ?? document.body;
  for (const img of root.querySelectorAll("img")) {
    const bucket = imageHostBucket(img.currentSrc || img.getAttribute("src") || "");
    counts[bucket] = (counts[bucket] ?? 0) + 1;
  }
  const activeFlag = document.querySelector("[data-people-route-active]");
  return {
    capturedAt: new Date().toISOString(),
    windowScrollY: Math.round(window.scrollY),
    home: {
      ...paneMetrics(homeEl),
      sentinelBelowPane,
      display: homeEl ? getComputedStyle(homeEl).display : null,
    },
    people: {
      mounted: peoplePane?.getAttribute("data-tab-mounted") ?? null,
      display: peoplePane instanceof HTMLElement ? getComputedStyle(peoplePane).display : null,
      routeActive: activeFlag?.getAttribute("data-people-route-active") ?? null,
      list: paneMetrics(listEl),
    },
    imageHostCounts: counts,
    note: "feed().bottomDistancePx follows window scroll. Compare it with home.remaining and sentinelBelowPane.",
  };
}

/** Install window.__echoDebug in development only. */
export function installEchoFeedDebug(): void {
  if (!enabled()) return;
  if (typeof window === "undefined") return;
  if (installed && window.__echoDebug) return;
  window.__echoDebug = buildApi();
  installed = true;
  if (isPerfFlagOn()) ensureLongTaskObserver();
  console.info(
    "[echoDebug] Ready. Try __echoDebug.feed() / .requests() / .events() / .perf()"
  );
}

/** Remove console API and observers (tests / HMR cleanup). */
export function uninstallEchoFeedDebug(): void {
  stopLongTaskObserver();
  if (notifyTimer != null) {
    clearTimeout(notifyTimer);
    notifyTimer = null;
  }
  clearIncidentCandidate();
  openIncidentFingerprint = null;
  incidents.length = 0;
  incidentSeq = 0;
  loadAttemptSeq = 0;
  listeners.clear();
  if (typeof window !== "undefined" && window.__echoDebug) {
    delete window.__echoDebug;
  }
  installed = false;
  registrants.clear();
  clearAll();
  filterContext = null;
  appListenerNotes = 0;
  requestDebugProvider = null;
  feedRpcDebugProvider = null;
}

export function __echoFeedDebugEventCountForTests(): number {
  return events.length;
}

export function __echoFeedDebugRegistrantCountForTests(): number {
  return registrants.size;
}

export function __resetEchoFeedDebugForTests(): void {
  uninstallEchoFeedDebug();
  devOverride = null;
  incidentConfirmMsOverride = null;
}

/** Force a synchronous incident evaluation (tests). */
export function __evaluateEchoFeedIncidentsForTests(): void {
  evaluateEchoFeedIncidents();
}

/** Seed a recorded incident directly (bounded-memory tests). */
export function __pushEchoFeedIncidentForTests(
  partial: Partial<EchoFeedDebugIncident> &
    Pick<EchoFeedDebugIncident, "fingerprint" | "reason">
): void {
  incidentSeq += 1;
  incidents.unshift({
    id: partial.id ?? `inc-${incidentSeq}`,
    startedAt: partial.startedAt ?? new Date().toISOString(),
    startedPerfMs: partial.startedPerfMs ?? now(),
    endedAt: partial.endedAt ?? null,
    durationMs: partial.durationMs ?? null,
    recovered: partial.recovered ?? true,
    status: "POTENTIALLY_STALLED",
    reason: partial.reason,
    evidence: partial.evidence ?? [partial.reason],
    fingerprint: partial.fingerprint,
    feedId: partial.feedId ?? "pf-test",
    tabId: partial.tabId ?? "home",
    surface: partial.surface ?? "home",
    summary: partial.summary ?? {
      hasMore: true,
      offset: 0,
      expectingPage: true,
      isLoadingMore: false,
      observerAttached: false,
      sentinelPresent: true,
      sentinelNearEnd: true,
      footer: "expecting",
      inFlightOffsetCount: 0,
      softRefreshInFlight: false,
      noGrowthBlocked: false,
      itemsLength: 0,
      lastBackendCount: null,
      loadGeneration: 0,
    },
    requestsSummary: partial.requestsSummary ?? {
      executingCount: 0,
      queued: 0,
      feedRpcInFlightCount: 0,
    },
    precedingEvents: partial.precedingEvents ?? [],
  });
  while (incidents.length > ECHO_FEED_INCIDENT_LIMIT) {
    incidents.pop();
  }
}
