/**
 * N1c: Opt-in tab transition timing diagnostics (DEV only).
 * Quiet by default. Enable: localStorage DBG_TAB_TRANSITION=1 (requires DEV).
 * Production never logs from the localStorage flag alone.
 *
 * Marks TAP → NAVIGATE → ACTIVE → PAINT_OPPORTUNITY (double-rAF).
 * Paint opportunity is not proof of full paint or interactivity.
 */

import { scheduleBottomTabNavPaintAck } from "./bottomTabNavTransition";
import {
  echoDebugNoteTabTransition,
  getEchoFeedLongTasksOverlapping,
} from "./echoFeedDebug";

export const TAB_TRANSITION_DEBUG_FLAG = "DBG_TAB_TRANSITION";

/** Destinations measured for main bottom-tab switches. */
export type TabTransitionDest = "home" | "people" | "messages" | "profile";

type Raf = (cb: FrameRequestCallback) => number;
type Caf = (id: number) => void;

type Transition = {
  id: number;
  dest: TabTransitionDest;
  path: string | null;
  tTap: number | null;
  tNavigate: number | null;
  /** useLayoutEffect: render + commit + layout effects, before paint. */
  tLayout: number | null;
  tActive: number | null;
  tContent: number | null;
  tPaint: number | null;
  warmReturn: boolean;
  cachedContentAvailable: boolean | null;
  cancelPaint: (() => void) | null;
};

let seq = 0;
let current: Transition | null = null;
/** Page bodies that actually ran during the current transition (flag on). */
const retainedRenders: Record<TabTransitionDest, number> = {
  home: 0,
  people: 0,
  messages: 0,
  profile: 0,
};

function resetRetainedRenders(): void {
  retainedRenders.home = 0;
  retainedRenders.people = 0;
  retainedRenders.messages = 0;
  retainedRenders.profile = 0;
}

/**
 * Count a retained page render. No-op unless the debug flag is on.
 * Called at the start of Home / People / Messages / Profile so LAYOUT can
 * show which trees ran before paint.
 */
export function tabTransitionNoteRetainedRender(tab: string): void {
  if (!ON() || !current) return;
  if (
    tab === "home" ||
    tab === "people" ||
    tab === "messages" ||
    tab === "profile"
  ) {
    retainedRenders[tab] += 1;
  }
}
/** Destinations that have been ACTIVE at least once this session (warm return). */
const visitedDests = new Set<TabTransitionDest>();
/** Test override: null = read localStorage; true/false force. */
let enabledOverride: boolean | null = null;

const IS_DEV = import.meta.env.DEV;

function readFlagEnabled(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(TAB_TRANSITION_DEBUG_FLAG) === "1"
    );
  } catch {
    return false;
  }
}

/**
 * DEV + DBG_TAB_TRANSITION=1. Production never enables from localStorage alone.
 * Test override bypasses the flag read but production builds leave override null.
 */
export function isTabTransitionDebugEnabled(): boolean {
  if (enabledOverride != null) return enabledOverride;
  if (!IS_DEV) return false;
  return readFlagEnabled();
}

function ON(): boolean {
  return isTabTransitionDebugEnabled();
}

function nowMs(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function fmtMs(ms: number): string {
  return `${ms.toFixed(1)}ms`;
}

function logLine(message: string): void {
  console.log(`[TabTransition] ${message}`);
}

function bridgeEcho(detail: Record<string, unknown>): void {
  if (!IS_DEV || !ON()) return;
  echoDebugNoteTabTransition(detail);
}

function cancelCurrentPaint(): void {
  if (!current?.cancelPaint) return;
  current.cancelPaint();
  current.cancelPaint = null;
}

/** Map BottomTab button index → measured destination (Create excluded). */
export function bottomTabIndexToDest(
  index: number
): TabTransitionDest | null {
  if (index === 0) return "home";
  if (index === 1) return "people";
  if (index === 3) return "messages";
  if (index === 4) return "profile";
  return null;
}

/**
 * TAP: valid pointer-up navigation commit on a measured tab.
 * Starts a new transition id (supersedes any in-flight measurement).
 * Returns transition id, or 0 when disabled / non-measured index.
 */
export function tabTransitionNotePointerTap(index: number): number {
  if (!ON()) return 0;
  const dest = bottomTabIndexToDest(index);
  if (!dest) return 0;

  cancelCurrentPaint();
  seq += 1;
  const id = seq;
  const tTap = nowMs();
  const warmReturn = visitedDests.has(dest);
  resetRetainedRenders();
  current = {
    id,
    dest,
    path: null,
    tTap,
    tNavigate: null,
    tLayout: null,
    tActive: null,
    tContent: null,
    tPaint: null,
    warmReturn,
    cachedContentAvailable: null,
    cancelPaint: null,
  };
  logLine(`#${id} TAP dest=${dest} warm=${warmReturn}`);
  bridgeEcho({
    phase: "tap",
    transitionId: id,
    dest,
    warmReturn,
  });
  return id;
}

/**
 * NAVIGATE: route navigation requested toward a main tab.
 * Correlates with a matching pending pointer TAP when present.
 */
export function tabTransitionNoteNavigate(
  dest: TabTransitionDest,
  path: string
): number {
  if (!ON()) return 0;
  const t = nowMs();

  if (
    current &&
    current.dest === dest &&
    current.tTap != null &&
    current.tNavigate == null
  ) {
    current.path = path;
    current.tNavigate = t;
    logLine(
      `#${current.id} NAVIGATE dest=${dest} path=${path} tap→navigate=${fmtMs(
        t - current.tTap
      )}`
    );
    bridgeEcho({
      phase: "navigate",
      transitionId: current.id,
      dest,
      path,
      warmReturn: current.warmReturn,
      tapToNavigateMs: Math.round(t - current.tTap),
    });
    return current.id;
  }

  cancelCurrentPaint();
  seq += 1;
  const id = seq;
  const warmReturn = visitedDests.has(dest);
  resetRetainedRenders();
  current = {
    id,
    dest,
    path,
    tTap: null,
    tNavigate: t,
    tLayout: null,
    tActive: null,
    tContent: null,
    tPaint: null,
    warmReturn,
    cachedContentAvailable: null,
    cancelPaint: null,
  };
  logLine(
    `#${id} NAVIGATE dest=${dest} path=${path} warm=${warmReturn} (no pointer tap)`
  );
  bridgeEcho({
    phase: "navigate",
    transitionId: id,
    dest,
    path,
    warmReturn,
  });
  return id;
}

function notePaintOpportunity(ownedId: number): void {
  if (!ON()) return;
  if (!current || current.id !== ownedId) return;
  if (current.tPaint != null) return;

  const t = nowMs();
  current.tPaint = t;
  current.cancelPaint = null;

  const windowStart =
    current.tTap ?? current.tNavigate ?? current.tActive ?? t;
  const overlappingLongTasks = getEchoFeedLongTasksOverlapping(windowStart, t);
  const longTaskCount = overlappingLongTasks.length;
  const longTaskMs = overlappingLongTasks.reduce(
    (sum, lt) => sum + lt.durationMs,
    0
  );

  const parts = [
    `#${ownedId} PAINT_OPPORTUNITY`,
    "label=double-rAF",
    "not=full-paint-or-interactive",
    `warm=${current.warmReturn}`,
  ];
  if (current.cachedContentAvailable != null) {
    parts.push(`cachedContent=${current.cachedContentAvailable}`);
  }
  if (current.tActive != null) {
    parts.push(`active→paintOpportunity=${fmtMs(t - current.tActive)}`);
  }
  if (current.tNavigate != null) {
    parts.push(`navigate→paintOpportunity=${fmtMs(t - current.tNavigate)}`);
  }
  if (current.tTap != null) {
    parts.push(`tap→paintOpportunity=${fmtMs(t - current.tTap)}`);
  }
  if (longTaskCount > 0) {
    parts.push(`longTasks=${longTaskCount}/${longTaskMs}ms`);
  }
  logLine(parts.join(" "));

  const summary = [
    `#${ownedId} SUMMARY dest=${current.dest}`,
    `warm=${current.warmReturn}`,
  ];
  if (current.tTap != null && current.tNavigate != null) {
    summary.push(
      `tap→navigate=${fmtMs(current.tNavigate - current.tTap)}`
    );
  }
  if (current.tNavigate != null && current.tLayout != null) {
    summary.push(
      `navigate→layout=${fmtMs(current.tLayout - current.tNavigate)}`
    );
  }
  if (current.tLayout != null && current.tActive != null) {
    summary.push(
      `layout→active=${fmtMs(current.tActive - current.tLayout)}`
    );
  }
  if (current.tNavigate != null && current.tActive != null) {
    summary.push(
      `navigate→active=${fmtMs(current.tActive - current.tNavigate)}`
    );
  }
  if (current.tActive != null && current.tContent != null) {
    summary.push(
      `active→content=${fmtMs(current.tContent - current.tActive)}`
    );
  }
  if (current.tActive != null) {
    summary.push(
      `active→paintOpportunity=${fmtMs(t - current.tActive)}`
    );
  }
  if (current.tTap != null) {
    summary.push(`tap→paintOpportunity=${fmtMs(t - current.tTap)}`);
  }
  logLine(summary.join(" "));

  bridgeEcho({
    phase: "paint_opportunity",
    transitionId: ownedId,
    dest: current.dest,
    warmReturn: current.warmReturn,
    cachedContentAvailable: current.cachedContentAvailable,
    activeToPaintMs:
      current.tActive != null ? Math.round(t - current.tActive) : null,
    tapToPaintMs: current.tTap != null ? Math.round(t - current.tTap) : null,
    navigateToPaintMs:
      current.tNavigate != null ? Math.round(t - current.tNavigate) : null,
    activeToContentMs:
      current.tActive != null && current.tContent != null
        ? Math.round(current.tContent - current.tActive)
        : null,
    overlappingLongTaskCount: longTaskCount,
    overlappingLongTaskMs: longTaskMs,
  });
}

/**
 * LAYOUT: destination URL tab has committed and useLayoutEffect has run.
 * This is before browser paint. The stamp is the first work in the callback.
 * navigate→layout is render, commit, and layout effects (including scroll restore).
 * It does not schedule paint and does not change navigation.
 */
export function tabTransitionNoteLayout(activeTab: string): void {
  if (!ON()) return;
  if (!current || current.tNavigate == null) return;
  if (activeTab !== current.dest) return;
  if (current.tLayout != null) return;

  const t = nowMs();
  current.tLayout = t;
  const id = current.id;
  const parts = [
    `#${id} LAYOUT dest=${activeTab}`,
    "label=useLayoutEffect",
    "before=paint",
    `navigate→layout=${fmtMs(t - current.tNavigate)}`,
  ];
  if (current.tTap != null) {
    parts.push(`tap→layout=${fmtMs(t - current.tTap)}`);
  }
  parts.push(
    `renders=h${retainedRenders.home}/p${retainedRenders.people}/m${retainedRenders.messages}/pr${retainedRenders.profile}`
  );
  logLine(parts.join(" "));
  bridgeEcho({
    phase: "layout",
    transitionId: id,
    dest: activeTab,
    warmReturn: current.warmReturn,
    navigateToLayoutMs: Math.round(t - current.tNavigate),
    tapToLayoutMs: current.tTap != null ? Math.round(t - current.tTap) : null,
    retainedRenders: { ...retainedRenders },
  });
}

/**
 * ACTIVE: destination tab is the active persistent tab.
 * Recorded in useEffect, so navigate→active includes layout→active (paint and
 * any main-thread work before passive effects). The stamp itself is not that work.
 * Schedules PAINT_OPPORTUNITY after two animation frames (owned by transition id).
 */
export function tabTransitionNoteActive(
  activeTab: string,
  opts?: { raf?: Raf; caf?: Caf }
): void {
  if (!ON()) return;
  if (!current || current.tNavigate == null) return;
  if (activeTab !== current.dest) return;
  if (current.tActive != null) return;

  const t = nowMs();
  current.tActive = t;
  const id = current.id;
  current.warmReturn = visitedDests.has(current.dest);
  visitedDests.add(current.dest);
  const parts = [
    `#${id} ACTIVE dest=${activeTab}`,
    `warm=${current.warmReturn}`,
    `navigate→active=${fmtMs(t - current.tNavigate)}`,
  ];
  if (current.tLayout != null) {
    parts.push(`layout→active=${fmtMs(t - current.tLayout)}`);
  }
  if (current.tTap != null) {
    parts.push(`tap→active=${fmtMs(t - current.tTap)}`);
  }
  logLine(parts.join(" "));
  bridgeEcho({
    phase: "active",
    transitionId: id,
    dest: activeTab,
    warmReturn: current.warmReturn,
    navigateToActiveMs: Math.round(t - current.tNavigate),
    navigateToLayoutMs:
      current.tLayout != null ? Math.round(current.tLayout - current.tNavigate) : null,
    layoutToActiveMs:
      current.tLayout != null ? Math.round(t - current.tLayout) : null,
    tapToActiveMs:
      current.tTap != null ? Math.round(t - current.tTap) : null,
  });

  cancelCurrentPaint();
  current.cancelPaint = scheduleBottomTabNavPaintAck(() => {
    notePaintOpportunity(id);
  }, opts);
}

/**
 * Phase 3A: destination already shows retained/cached content (warm return).
 * Does not wait on network. Safe to call from feed visibility when items exist.
 */
export function tabTransitionNoteContentVisible(
  dest: TabTransitionDest,
  opts?: { cachedContentAvailable?: boolean }
): void {
  if (!ON()) return;
  if (!current || current.dest !== dest) return;
  if (current.tActive == null) return;
  if (current.tContent != null) return;

  const t = nowMs();
  current.tContent = t;
  if (opts?.cachedContentAvailable != null) {
    current.cachedContentAvailable = opts.cachedContentAvailable;
  } else if (current.cachedContentAvailable == null) {
    current.cachedContentAvailable = current.warmReturn;
  }
  logLine(
    `#${current.id} CONTENT_VISIBLE dest=${dest} cached=${current.cachedContentAvailable} active→content=${fmtMs(
      t - current.tActive
    )}`
  );
  bridgeEcho({
    phase: "content_visible",
    transitionId: current.id,
    dest,
    warmReturn: current.warmReturn,
    cachedContentAvailable: current.cachedContentAvailable,
    activeToContentMs: Math.round(t - current.tActive),
  });
}

/**
 * Phase 3A: warm tab return — retained shell is already in DOM (display toggle).
 * No-ops on cold first entry; does not wait for network.
 */
export function tabTransitionNoteWarmCachedContentVisible(
  dest: string
): void {
  if (!ON()) return;
  if (
    dest !== "home" &&
    dest !== "people" &&
    dest !== "messages" &&
    dest !== "profile"
  ) {
    return;
  }
  if (!current || current.dest !== dest) return;
  if (!current.warmReturn) return;
  tabTransitionNoteContentVisible(dest, { cachedContentAvailable: true });
}

/** Test helpers — not used in production paths. */
export function __setTabTransitionDebugEnabledForTests(
  value: boolean | null
): void {
  enabledOverride = value;
}

export type TabSwipeSettleHint = {
  id: number;
  from: string;
  to: string;
  progress: number;
};

/**
 * One sample around swipe settlement. No-op unless DEV and
 * localStorage DBG_TAB_TRANSITION=1. Not called from the pointer-move path.
 *
 * Physical Android: load the Vite dev server in the WebView (a release
 * bundle keeps this off), then in the WebView console run
 * localStorage.setItem("DBG_TAB_TRANSITION", "1") and reload. Complete one
 * swipe. The console prints [TabTransition] settle lines for animated-end,
 * final-paint, destination-active, before-cleanup, after-cleanup, and
 * resting-frame. Remove the key to stop.
 */
export type TabSwipeOutcomeDetail = {
  gesture: number;
  from: string;
  to: string;
  claimed: boolean;
  dx: number;
  durationMs: number;
  eligible: boolean;
  terminal: string;
  captured: boolean;
  complete: boolean;
  reason: string;
};

/** One line per claimed swipe. DEV + DBG_TAB_TRANSITION=1. No move samples. */
export function noteTabSwipeOutcome(detail: TabSwipeOutcomeDetail): void {
  if (!ON()) return;
  logLine(`swipe ${JSON.stringify(detail)}`);
}

export function noteTabSwipeSettlement(
  stage: string,
  hint: TabSwipeSettleHint | null,
): void {
  if (!ON() || !hint || typeof document === "undefined") return;
  const readPane = (tab: string) => {
    const el = document.querySelector(`[data-tab="${tab}"]`);
    if (!(el instanceof HTMLElement)) return null;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      x: Math.round(box.x),
      y: Math.round(box.y),
      w: Math.round(box.width),
      h: Math.round(box.height),
      transform: style.transform,
      opacity: style.opacity,
      mask: style.maskImage,
      webkitMask: style.webkitMaskImage,
      z: style.zIndex,
      display: style.display,
      overflow: style.overflow,
      scrollTop: el.scrollTop,
    };
  };
  const readBox = (selector: string) => {
    const el = document.querySelector(selector);
    if (!(el instanceof HTMLElement)) return null;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      x: Math.round(box.x),
      y: Math.round(box.y),
      w: Math.round(box.width),
      h: Math.round(box.height),
      bg: style.backgroundColor,
      border: style.border,
      shadow: style.boxShadow,
      transition: style.transitionProperty,
      opacity: style.opacity,
    };
  };
  logLine(
    `settle ${stage} id=${hint.id} ${hint.from}->${hint.to} p=${hint.progress.toFixed(3)} t=${fmtMs(nowMs())} ${JSON.stringify({
      source: readPane(hint.from),
      destination: readPane(hint.to),
      pill: readBox("[data-tab-pill]"),
      face: readBox(`[data-tab-slot="${hint.to}"]`),
    })}`,
  );
}

export function __resetTabTransitionDebugForTests(): void {
  cancelCurrentPaint();
  current = null;
  seq = 0;
  visitedDests.clear();
  enabledOverride = null;
}

export function __peekTabTransitionDebugForTests(): {
  id: number;
  dest: TabTransitionDest;
  tTap: number | null;
  tNavigate: number | null;
  tLayout: number | null;
  tActive: number | null;
  tContent: number | null;
  tPaint: number | null;
  warmReturn: boolean;
} | null {
  if (!current) return null;
  return {
    id: current.id,
    dest: current.dest,
    tTap: current.tTap,
    tNavigate: current.tNavigate,
    tLayout: current.tLayout,
    tActive: current.tActive,
    tContent: current.tContent,
    tPaint: current.tPaint,
    warmReturn: current.warmReturn,
  };
}
