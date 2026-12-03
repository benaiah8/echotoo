/**
 * DEV-only Home reload-scroll ownership timeline.
 *
 * Opt-in:
 *   localStorage.setItem('DBG_HOME_RELOAD_SCROLL','1'); location.reload();
 *
 * Capture:
 *   __echoDebug.reloadScroll()
 *
 * Observation only — never scrolls, never changes history.scrollRestoration.
 */

import {
  echoDebugNote,
  sanitizeEchoDebugKey,
  type EchoFeedDebugEvent,
  type EchoFeedDebugEventType,
} from "./echoFeedDebug";
import { isDocumentReloadNavigation } from "./homeBrowseScrollPosition";

export const HOME_RELOAD_SCROLL_DEBUG_FLAG = "DBG_HOME_RELOAD_SCROLL";
/** Max continuous observation after session start. */
export const HOME_RELOAD_SCROLL_OBSERVE_MS = 3000;
/** Periodic height/Y samples during the window (not every scroll). */
export const HOME_RELOAD_SCROLL_SAMPLE_MS = 500;
/** Ignore tiny scroll jitter when recording scroll events. */
export const HOME_RELOAD_SCROLL_DELTA_PX = 8;
export const HOME_RELOAD_SCROLL_EVENT_LIMIT = 80;

export type HomeReloadScrollDebugEvent = {
  t: number;
  dtMs: number;
  type: string;
  detail?: Record<string, unknown>;
};

let flagOverride: boolean | null = null;
let sessionActive = false;
let sessionStartedAt = 0;
let sampleTimer: ReturnType<typeof setInterval> | null = null;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let scrollUnsub: (() => void) | null = null;
let lastSampledY = -1;
let lastFeedKeyLabel: string | null = null;
const localEvents: HomeReloadScrollDebugEvent[] = [];

export function __setHomeReloadScrollDebugFlagForTests(on: boolean | null): void {
  flagOverride = on;
}

export function isHomeReloadScrollDebugEnabled(): boolean {
  if (flagOverride != null) return flagOverride;
  if (!import.meta.env.DEV) return false;
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(HOME_RELOAD_SCROLL_DEBUG_FLAG) === "1"
    );
  } catch {
    return false;
  }
}

function now(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function readScrollSnapshot(): {
  scrollY: number;
  scrollHeight: number;
  innerHeight: number;
} {
  if (typeof window === "undefined") {
    return { scrollY: 0, scrollHeight: 0, innerHeight: 0 };
  }
  const el = document.documentElement;
  const body = document.body;
  return {
    scrollY: Math.round(window.scrollY || 0),
    scrollHeight: Math.max(el?.scrollHeight ?? 0, body?.scrollHeight ?? 0),
    innerHeight: window.innerHeight || 0,
  };
}

function readNavType(): string | null {
  try {
    const entries = performance.getEntriesByType?.(
      "navigation"
    ) as Array<{ type?: string }> | undefined;
    const t = entries?.[0]?.type;
    if (typeof t === "string") return t;
  } catch {
    /* ignore */
  }
  try {
    const legacy = (
      performance as Performance & { navigation?: { type?: number } }
    ).navigation?.type;
    if (typeof legacy === "number") return `legacy:${legacy}`;
  } catch {
    /* ignore */
  }
  return null;
}

function readScrollRestoration(): string | null {
  try {
    return typeof history !== "undefined" && history.scrollRestoration
      ? String(history.scrollRestoration)
      : null;
  } catch {
    return null;
  }
}

/** Stable non-PII label for a feed cache key. */
export function labelHomeBrowseFeedKeyForDebug(feedCacheKey: string): string {
  const sanitized = sanitizeEchoDebugKey(feedCacheKey || "(empty)");
  // Keep a short fingerprint so key changes are visible without raw ids.
  let hash = 0;
  for (let i = 0; i < sanitized.length; i += 1) {
    hash = (hash * 31 + sanitized.charCodeAt(i)) | 0;
  }
  const finger = (hash >>> 0).toString(16).padStart(8, "0");
  return `feed:${finger}:${sanitized.length}`;
}

function pushLocal(
  type: string,
  detail?: Record<string, unknown>
): void {
  if (!sessionActive && type !== "home_reload_session_end") return;
  const t = now();
  const dtMs = sessionStartedAt > 0 ? Math.max(0, Math.round(t - sessionStartedAt)) : 0;
  const row: HomeReloadScrollDebugEvent = {
    t,
    dtMs,
    type,
    detail: detail ? { ...detail } : undefined,
  };
  localEvents.push(row);
  while (localEvents.length > HOME_RELOAD_SCROLL_EVENT_LIMIT) {
    localEvents.shift();
  }
  // Mirror into shared __echoDebug.events for one console surface.
  try {
    echoDebugNote(type as EchoFeedDebugEventType, detail);
  } catch {
    /* echo may be uninstalled in tests */
  }
}

function installReloadScrollSummaryHook(): void {
  if (!import.meta.env.DEV) return;
  if (typeof globalThis === "undefined") return;
  (
    globalThis as {
      __echoHomeReloadScrollSummary?: () => Record<string, unknown>;
    }
  ).__echoHomeReloadScrollSummary = () => {
    let echoEvents: EchoFeedDebugEvent[] | undefined;
    try {
      if (typeof window !== "undefined" && window.__echoDebug?.events) {
        echoEvents = window.__echoDebug.events(100);
      }
    } catch {
      echoEvents = undefined;
    }
    return getHomeReloadScrollDebugSummary(echoEvents);
  };
}

installReloadScrollSummaryHook();

function stopSampling(): void {
  if (sampleTimer != null) {
    clearInterval(sampleTimer);
    sampleTimer = null;
  }
  if (stopTimer != null) {
    clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (scrollUnsub) {
    scrollUnsub();
    scrollUnsub = null;
  }
}

function endSession(reason: string): void {
  if (!sessionActive) return;
  const snap = readScrollSnapshot();
  pushLocal("home_reload_session_end", {
    reason,
    ...snap,
    observeMs: HOME_RELOAD_SCROLL_OBSERVE_MS,
  });
  sessionActive = false;
  stopSampling();
}

/**
 * Start a short Home init observation window. Idempotent per document session
 * until explicitly stopped; no-ops when flag off.
 */
export function startHomeReloadScrollDebug(input: {
  pathname?: string;
  isReload?: boolean;
  feedKey?: string;
}): void {
  if (!isHomeReloadScrollDebugEnabled()) return;
  if (typeof window === "undefined") return;
  if (sessionActive) return;

  sessionActive = true;
  sessionStartedAt = now();
  localEvents.length = 0;
  lastSampledY = -1;
  lastFeedKeyLabel = input.feedKey
    ? labelHomeBrowseFeedKeyForDebug(input.feedKey)
    : null;

  const snap = readScrollSnapshot();
  const isReload =
    typeof input.isReload === "boolean"
      ? input.isReload
      : isDocumentReloadNavigation();

  pushLocal("home_reload_nav", {
    navType: readNavType(),
    isReload,
    scrollRestoration: readScrollRestoration(),
    pathname: input.pathname ?? null,
    feedKeyLabel: lastFeedKeyLabel,
    ...snap,
  });

  sampleTimer = setInterval(() => {
    if (!sessionActive) return;
    const s = readScrollSnapshot();
    if (
      lastSampledY >= 0 &&
      Math.abs(s.scrollY - lastSampledY) < HOME_RELOAD_SCROLL_DELTA_PX
    ) {
      // Still record height growth even when Y is stable.
      pushLocal("home_scroll_sample", {
        ...s,
        yDelta: s.scrollY - lastSampledY,
        reason: "interval",
      });
    } else {
      pushLocal("home_scroll_sample", {
        ...s,
        yDelta: lastSampledY < 0 ? 0 : s.scrollY - lastSampledY,
        reason: "interval",
      });
      lastSampledY = s.scrollY;
    }
  }, HOME_RELOAD_SCROLL_SAMPLE_MS);

  const onScroll = () => {
    if (!sessionActive) return;
    const s = readScrollSnapshot();
    if (
      lastSampledY >= 0 &&
      Math.abs(s.scrollY - lastSampledY) < HOME_RELOAD_SCROLL_DELTA_PX
    ) {
      return;
    }
    const prev = lastSampledY;
    lastSampledY = s.scrollY;
    pushLocal("home_scroll_sample", {
      ...s,
      yDelta: prev < 0 ? 0 : s.scrollY - prev,
      reason: "scroll",
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  scrollUnsub = () => window.removeEventListener("scroll", onScroll);

  stopTimer = setTimeout(() => {
    endSession("observe_window_elapsed");
  }, HOME_RELOAD_SCROLL_OBSERVE_MS);
}

export function noteHomeReloadScrollGate(detail: {
  applied: boolean;
  reason?: string;
  feedKey?: string;
  shellVisible?: boolean;
  searchActive?: boolean;
}): void {
  if (!isHomeReloadScrollDebugEnabled()) return;
  if (!sessionActive) return;
  const snap = readScrollSnapshot();
  pushLocal("home_reload_gate", {
    applied: detail.applied,
    reason: detail.reason ?? null,
    feedKeyLabel: detail.feedKey
      ? labelHomeBrowseFeedKeyForDebug(detail.feedKey)
      : lastFeedKeyLabel,
    shellVisible: detail.shellVisible ?? null,
    searchActive: detail.searchActive ?? null,
    ...snap,
  });
}

export function noteHomeBrowseFeedKeyChange(feedKey: string): void {
  if (!isHomeReloadScrollDebugEnabled()) return;
  const next = labelHomeBrowseFeedKeyForDebug(feedKey);
  if (next === lastFeedKeyLabel) return;
  // Explicit key changes are kept even after the sample window ends.
  const wasActive = sessionActive;
  if (!wasActive) {
    sessionActive = true;
    if (sessionStartedAt <= 0) sessionStartedAt = now();
  }
  const from = lastFeedKeyLabel;
  lastFeedKeyLabel = next;
  const snap = readScrollSnapshot();
  pushLocal("home_feed_key_change", {
    from,
    to: next,
    ...snap,
  });
  if (!wasActive) {
    sessionActive = false;
  }
}

export function noteHomeStoredScrollRestoreAttempt(detail: {
  source: "mount" | "shell" | "reload_gate" | "skip_top";
  targetY: number;
  feedKey?: string;
  blocked?: boolean;
  applied?: boolean;
}): void {
  if (!isHomeReloadScrollDebugEnabled()) return;
  // Explicit restore attempts are kept even after the sample window ends.
  const wasActive = sessionActive;
  if (!wasActive) {
    sessionActive = true;
    if (sessionStartedAt <= 0) sessionStartedAt = now();
  }
  const snap = readScrollSnapshot();
  pushLocal("home_scroll_restore_attempt", {
    source: detail.source,
    targetY: detail.targetY,
    blocked: detail.blocked ?? false,
    applied: detail.applied ?? null,
    feedKeyLabel: detail.feedKey
      ? labelHomeBrowseFeedKeyForDebug(detail.feedKey)
      : lastFeedKeyLabel,
    ...snap,
  });
  if (!wasActive) {
    sessionActive = false;
  }
}

export function noteHomeBrowseScrollTo(detail: {
  source: string;
  targetY: number;
  feedKey?: string;
}): void {
  if (!isHomeReloadScrollDebugEnabled()) return;
  const wasActive = sessionActive;
  if (!wasActive) {
    sessionActive = true;
    if (sessionStartedAt <= 0) sessionStartedAt = now();
  }
  const before = readScrollSnapshot();
  pushLocal("home_app_scroll_to", {
    source: detail.source,
    targetY: detail.targetY,
    feedKeyLabel: detail.feedKey
      ? labelHomeBrowseFeedKeyForDebug(detail.feedKey)
      : lastFeedKeyLabel,
    scrollYBefore: before.scrollY,
    scrollHeight: before.scrollHeight,
  });
  // Capture Y after the browser applies scrollTo (next task).
  setTimeout(() => {
    if (!isHomeReloadScrollDebugEnabled()) return;
    const after = readScrollSnapshot();
    const prevActive = sessionActive;
    if (!prevActive) sessionActive = true;
    pushLocal("home_app_scroll_to_settled", {
      source: detail.source,
      targetY: detail.targetY,
      ...after,
    });
    if (!prevActive) sessionActive = false;
  }, 0);
  if (!wasActive) {
    sessionActive = false;
  }
}

export function getHomeReloadScrollDebugTimeline(): HomeReloadScrollDebugEvent[] {
  return localEvents.map((e) => ({
    ...e,
    detail: e.detail ? { ...e.detail } : undefined,
  }));
}

export function getHomeReloadScrollDebugSummary(echoEvents?: EchoFeedDebugEvent[]): {
  timeline: HomeReloadScrollDebugEvent[];
  interpretation: string[];
  feedEvents: Array<{ type: string; dtMs: number; detail?: Record<string, unknown> }>;
} {
  const timeline = getHomeReloadScrollDebugTimeline();
  const interpretation: string[] = [];
  const restoreApps = timeline.filter(
    (e) =>
      e.type === "home_scroll_restore_attempt" &&
      e.detail?.applied === true &&
      typeof e.detail?.targetY === "number" &&
      (e.detail.targetY as number) > 0
  );
  const appScrollToDeep = timeline.filter(
    (e) =>
      e.type === "home_app_scroll_to" &&
      typeof e.detail?.targetY === "number" &&
      (e.detail.targetY as number) > 0
  );
  const yJumpWithoutApp = timeline.filter((e) => {
    if (e.type !== "home_scroll_sample") return false;
    const y = e.detail?.scrollY;
    const delta = e.detail?.yDelta;
    return typeof y === "number" && y > 50 && typeof delta === "number" && delta > 50;
  });

  if (restoreApps.length > 0 || appScrollToDeep.length > 0) {
    interpretation.push(
      "APP: stored restore or Home scrollTo with targetY>0 observed — likely app ownership."
    );
  }
  if (
    yJumpWithoutApp.length > 0 &&
    restoreApps.length === 0 &&
    appScrollToDeep.length === 0
  ) {
    interpretation.push(
      "BROWSER?: scrollY jumped without home_scroll_restore_attempt/home_app_scroll_to — likely native restoration or layout anchoring."
    );
  }
  if (timeline.some((e) => e.type === "home_feed_key_change")) {
    interpretation.push(
      "Feed key changed during init — check restore attempts after home_feed_key_change."
    );
  }
  if (!timeline.some((e) => e.type === "home_reload_gate" && e.detail?.applied)) {
    interpretation.push(
      "Reload gate did not record applied=true — detection/early-return may have skipped reload-to-top."
    );
  }

  const t0 = timeline[0]?.t ?? 0;
  const feedEvents = (echoEvents ?? [])
    .filter((e) =>
      e.type === "page_accepted" ||
      e.type === "page_append_commit" ||
      e.type === "page_append_paint"
    )
    .slice(-20)
    .map((e) => ({
      type: e.type,
      dtMs: Math.max(0, Math.round(e.t - t0)),
      detail: e.detail ? { ...e.detail } : undefined,
    }));

  return { timeline, interpretation, feedEvents };
}

export function stopHomeReloadScrollDebug(): void {
  endSession("manual_stop");
}

export function __resetHomeReloadScrollDebugForTests(): void {
  stopSampling();
  sessionActive = false;
  sessionStartedAt = 0;
  lastSampledY = -1;
  lastFeedKeyLabel = null;
  localEvents.length = 0;
  flagOverride = null;
}
