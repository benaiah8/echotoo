/**
 * Finger gesture decisions. Progress is 0 at the committed tab and 1 at the
 * adjacent tab. The URL changes only when a gesture completes.
 */

export const TAB_SWIPE_CLAIM_PX = 12;
export const TAB_SWIPE_COMPLETE_PROGRESS = 0.3;
export const TAB_SWIPE_FLICK_PX_PER_MS = 0.5;
export const TAB_SWIPE_SETTLE_MS = 220;
export const TAB_SWIPE_EASING = "cubic-bezier(0.33, 1, 0.68, 1)";
export const TAB_SWIPE_EDGE_PX = 24;

export function tabSwipeShouldYieldToScroll(dx: number, dy: number): boolean {
  return Math.abs(dy) > TAB_SWIPE_CLAIM_PX && Math.abs(dy) >= Math.abs(dx);
}

export function tabSwipeShouldClaim(dx: number, dy: number): boolean {
  return Math.abs(dx) >= TAB_SWIPE_CLAIM_PX && Math.abs(dx) > Math.abs(dy);
}

export function tabSwipeShouldComplete(
  progress: number,
  velocityPxPerMs: number,
): boolean {
  if (progress >= TAB_SWIPE_COMPLETE_PROGRESS) return true;
  return progress > 0.05 && velocityPxPerMs >= TAB_SWIPE_FLICK_PX_PER_MS;
}

/**
 * Both panes use this box. Direction changes translateX only.
 * The box is the tab column, not a position:fixed viewport layer.
 */
export function tabSwipeSharedPaneBox(
  width: number,
  height: number,
): { position: "absolute"; left: number; top: number; width: number; height: number } {
  return { position: "absolute", left: 0, top: 0, width, height };
}

export function retainedPaneElement(tab: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const el = document.querySelector(`[data-tab="${tab}"]`);
  return el instanceof HTMLElement ? el : null;
}

export function retainedPaneOwnsScroll(pane: HTMLElement): boolean {
  const overflowY = window.getComputedStyle(pane).overflowY;
  return overflowY === "auto" || overflowY === "scroll";
}

/** Diagnostic Home inner scroller, when that control is active. */
export function homeInnerScrollElement(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const el = document.querySelector(
    '[data-tab="home"] [data-home-inner-scroll="true"]',
  );
  return el instanceof HTMLElement ? el : null;
}

/** The surface that currently owns Home vertical scrolling. Null means the document. */
export function homeVerticalScrollElement(): HTMLElement | null {
  const inner = homeInnerScrollElement();
  if (inner && retainedPaneOwnsScroll(inner)) return inner;
  const pane = retainedPaneElement("home");
  if (pane?.getAttribute("data-home-scroll-owner") === "document") return null;
  if (pane && retainedPaneOwnsScroll(pane)) return pane;
  return null;
}

function retainedScrollOwner(tab: string): HTMLElement | null {
  if (tab === "home") return homeVerticalScrollElement();
  return retainedPaneElement(tab);
}

/** True when this node lives in a retained pane that owns vertical scrolling. */
export function ancestorRetainedPaneOwnsScroll(
  node: Element | null,
): boolean {
  if (!node || typeof window === "undefined") return false;
  const pane = node.closest("[data-tab]");
  if (!(pane instanceof HTMLElement)) return false;
  if (retainedPaneOwnsScroll(pane)) return true;
  if (pane.getAttribute("data-tab") !== "home") return false;
  const inner = homeInnerScrollElement();
  return inner != null && retainedPaneOwnsScroll(inner);
}

/** Remaining scrollable distance of the owning Home surface. */
export function retainedPaneMaxScrollY(tab: string): number {
  const pane = retainedScrollOwner(tab);
  if (pane && typeof window !== "undefined" && retainedPaneOwnsScroll(pane)) {
    return Math.max(0, pane.scrollHeight - pane.clientHeight);
  }
  if (typeof window === "undefined" || typeof document === "undefined") return 0;
  const el = document.documentElement;
  const body = document.body;
  const scrollHeight = Math.max(el?.scrollHeight ?? 0, body?.scrollHeight ?? 0);
  return Math.max(0, scrollHeight - window.innerHeight);
}

/** The retained pane's scrollTop when that pane is the scrolling surface. */
export function retainedPaneScrollTop(tab: string): number {
  const pane = retainedScrollOwner(tab);
  if (!pane || typeof window === "undefined") {
    return typeof window === "undefined" ? 0 : window.scrollY;
  }
  if (retainedPaneOwnsScroll(pane)) return pane.scrollTop;
  return window.scrollY;
}

/**
 * Write the retained pane when it is the scroller.
 * Window is written only when that pane does not own vertical scroll.
 */
export function writeRetainedPaneScrollTop(
  tab: string,
  top: number,
  behavior: ScrollBehavior = "auto"
): void {
  const pane = retainedScrollOwner(tab);
  const next = Math.max(0, top);
  if (pane && retainedPaneOwnsScroll(pane)) {
    if (behavior === "auto") pane.scrollTop = next;
    else pane.scrollTo({ top: next, behavior });
    return;
  }
  if (typeof window !== "undefined") window.scrollTo({ top: next, behavior });
}

export function scrollRetainedPaneToTop(tab: string): void {
  writeRetainedPaneScrollTop(tab, 0, "smooth");
}

/**
 * Dark-icon clip inside a tab face, as percentages of that face.
 * left/right are the unpainted sides. A full miss is clipped away.
 */
export function tabSwipeIconClip(
  face: { left: number; width: number },
  pill: { left: number; width: number },
): { left: number; right: number } {
  if (face.width <= 0) return { left: 100, right: 0 };
  const overlapLeft = Math.max(face.left, pill.left);
  const overlapRight = Math.min(face.left + face.width, pill.left + pill.width);
  if (overlapRight <= overlapLeft) return { left: 100, right: 0 };
  return {
    left: ((overlapLeft - face.left) / face.width) * 100,
    right: ((face.left + face.width - overlapRight) / face.width) * 100,
  };
}

/** Pill travels between the measured tab faces. Widths may differ. */
export function tabSwipeIndicatorBox(
  from: { left: number; width: number },
  to: { left: number; width: number },
  progress: number,
): { left: number; width: number } {
  const t = Math.min(1, Math.max(0, progress));
  return {
    left: from.left + (to.left - from.left) * t,
    width: from.width + (to.width - from.width) * t,
  };
}

/** Keep a remembered element scroll inside the scroller's current range. */
export function clampElementScrollTop(
  scrollHeight: number,
  clientHeight: number,
  requested: number,
): number {
  const max = Math.max(0, scrollHeight - clientHeight);
  if (!Number.isFinite(requested) || requested <= 0) return 0;
  return Math.min(requested, max);
}

/** 1 = filled artwork. The outgoing icon fades toward outline; the incoming icon fades toward fill. */
export function tabSwipeFilledOpacity(
  slot: string,
  from: string,
  to: string,
  progress: number,
): number {
  const clamped = Math.min(1, Math.max(0, progress));
  if (slot === from) return 1 - clamped;
  if (slot === to) return clamped;
  return 0;
}

export type TabSwipePillChrome = {
  background: string;
  borderColor: string;
  boxShadow: string;
};

const FEED_PILL_CHROME: TabSwipePillChrome = {
  background: "var(--bottom-tab-feed-notif-active-bg)",
  borderColor: "var(--bottom-tab-feed-notif-active-border)",
  boxShadow: "var(--bottom-tab-feed-notif-active-shadow)",
};

/**
 * Chrome for the commit frame, while the traveling pill is still the visible
 * selection. Home, People, and Messages match their resting face, including
 * the 1px border. Create matches its own resting face. Profile keeps the
 * traveling chip until that face takes over, so the avatar is not given a
 * solid chip and is not left with a blank frame.
 */
export function tabSwipeSettledPillChrome(
  destination: string,
): TabSwipePillChrome {
  if (destination === "create") {
    return {
      background: "var(--bottom-tab-create-active-bg)",
      borderColor: "var(--bottom-tab-create-active-bg)",
      boxShadow: "var(--glass-active-shadow)",
    };
  }
  return FEED_PILL_CHROME;
}

/** 1 = BottomTab fully retracted because Create is the destination being shown. */
export function tabSwipeCreateImmersion(
  from: string,
  to: string,
  progress: number,
): number {
  const clamped = Math.min(1, Math.max(0, progress));
  if (to === "create") return clamped;
  if (from === "create") return 1 - clamped;
  return 0;
}

/** Forward moves the source left. Incoming sits one column toward the finger. */
/** Maximum feather on the outgoing edge. Zero at both gesture endpoints. */
export const TAB_SWIPE_EDGE_FEATHER_PX = 34;

/**
 * Outgoing page alpha. Steep enough that both pages are still on screen
 * when the outgoing page is already clearly quieter.
 * 0 → 1, 0.25 → ~0.67, 0.5 → ~0.52, 0.75 → ~0.40, 1 → 0.30.
 */
export function tabSwipeOutgoingOpacity(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - 0.7 * Math.pow(clamped, 0.55);
}

/** Full width by about 22% of the drag, held while both pages share the viewport. */
export function tabSwipeEdgeFeatherPx(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  if (clamped <= 0 || clamped >= 1) return 0;
  const rise = Math.min(1, clamped / 0.22);
  const fall = Math.min(1, (1 - clamped) / 0.12);
  const px = TAB_SWIPE_EDGE_FEATHER_PX * rise * fall;
  return px < 0.5 ? 0 : px;
}

/**
 * Maps linear time to the same curve the pill used to transition with.
 * Settlement samples this once per frame for every painted property.
 */
export function tabSwipeSettleEase(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  const cx1 = 0.33;
  const cx2 = 0.68;
  let guess = x;
  for (let i = 0; i < 6; i += 1) {
    const inv = 1 - guess;
    const bezX =
      3 * inv * inv * guess * cx1 + 3 * inv * guess * guess * cx2 + guess * guess * guess;
    const dx =
      3 * inv * inv * cx1 +
      6 * inv * guess * (cx2 - cx1) +
      3 * guess * guess * (1 - cx2);
    if (Math.abs(dx) < 1e-5) break;
    guess = Math.min(1, Math.max(0, guess - (bezX - x) / dx));
  }
  const inv = 1 - guess;
  const cy1 = 1;
  const cy2 = 1;
  return 3 * inv * inv * guess * cy1 + 3 * inv * guess * guess * cy2 + guess * guess * guess;
}

/**
 * Outgoing page scale. Layout size stays the same; only the painted page
 * contracts, from the edge that meets the incoming page.
 * 0 → 1, 0.5 → about 0.96, 1 → about 0.945.
 */
export function tabSwipeOutgoingScale(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - 0.055 * Math.pow(clamped, 0.45);
}

/** The edge of the outgoing page that faces the incoming page. */
export function tabSwipeOutgoingOrigin(sign: 1 | -1): string {
  return sign === 1 ? "right center" : "left center";
}
export function tabSwipeEdgeMask(
  sign: 1 | -1,
  featherPx: number,
  widthPx: number,
): string {
  if (featherPx < 0.5 || widthPx < 1) return "";
  const edge = Math.min(widthPx, featherPx);
  const solid = Math.max(0, widthPx - edge);
  const direction = sign === 1 ? "to right" : "to left";
  return `linear-gradient(${direction}, rgba(0,0,0,1) ${solid.toFixed(1)}px, rgba(0,0,0,0) ${widthPx.toFixed(1)}px)`;
}

/**
 * Android WebView flashes black when this mask is combined with the outgoing
 * scale on the same pane. Profile and People both lost the flash when the
 * mask was removed, and People also lost it when scale was removed instead.
 * Android keeps translation, opacity, and scale, and skips the mask on every
 * outgoing tab. Web and iOS keep the feather. The mask box is the pane's
 * layout width, then the transform scales that masked layer.
 */
export function tabSwipeOutgoingEdgeMask(
  _from: string,
  sign: 1 | -1,
  featherPx: number,
  widthPx: number,
  android: boolean,
): string {
  if (android) return "";
  return tabSwipeEdgeMask(sign, featherPx, widthPx);
}

/** Opt-in paint isolation. Absent keys keep the shipped gesture. */
export type TabSwipePaintProbe = {
  mask?: boolean;
  scale?: boolean;
  opacity?: boolean;
};

export const TAB_SWIPE_PAINT_PROBE_KEY = "DBG_TAB_PAINT";

/**
 * `mask: false` clears the feather on every outgoing pane.
 * `mask: true` paints the feather even on Android.
 * `scale: false` and `opacity: false` keep translation and drop that one effect.
 */
export function resolveTabSwipeOutgoingPaint(args: {
  from: string;
  sign: 1 | -1;
  featherPx: number;
  widthPx: number;
  android: boolean;
  scale: number;
  opacity: number;
  probe?: TabSwipePaintProbe | null;
}): { mask: string; scale: number; opacity: number } {
  const probe = args.probe;
  const mask =
    probe?.mask === false
      ? ""
      : probe?.mask === true
        ? tabSwipeEdgeMask(args.sign, args.featherPx, args.widthPx)
        : tabSwipeOutgoingEdgeMask(
            args.from,
            args.sign,
            args.featherPx,
            args.widthPx,
            args.android,
          );
  return {
    mask,
    scale: probe?.scale === false ? 1 : args.scale,
    opacity: probe?.opacity === false ? 1 : args.opacity,
  };
}

let paintProbeLoaded = false;
let paintProbeMemory: TabSwipePaintProbe | null = null;

function readStoredPaintProbe(): TabSwipePaintProbe | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(TAB_SWIPE_PAINT_PROBE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TabSwipePaintProbe;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Development sessions only. A production WebView ignores DBG_TAB_PAINT and
 * does not expose a paint override.
 */
export function readTabSwipePaintProbe(): TabSwipePaintProbe | null {
  if (!import.meta.env.DEV) return null;
  if (!paintProbeLoaded) {
    paintProbeLoaded = true;
    paintProbeMemory = readStoredPaintProbe();
  }
  return paintProbeMemory;
}

/** `null` restores the shipped gesture, including the Android mask skip. */
export function setTabSwipePaintProbe(
  next: TabSwipePaintProbe | null,
): TabSwipePaintProbe | null {
  paintProbeLoaded = true;
  paintProbeMemory = next;
  if (typeof localStorage !== "undefined") {
    try {
      if (!next) localStorage.removeItem(TAB_SWIPE_PAINT_PROBE_KEY);
      else localStorage.setItem(TAB_SWIPE_PAINT_PROBE_KEY, JSON.stringify(next));
    } catch {
      /* A private WebView can refuse storage. The memory switch still applies. */
    }
  }
  return paintProbeMemory;
}

export function tabSwipeTranslateX(
  role: "source" | "incoming",
  sign: 1 | -1,
  progress: number,
  width: number,
  overlapPx = 0,
): number {
  const clamped = Math.min(1, Math.max(0, progress));
  if (role === "source") return -sign * clamped * width;
  const overlap = overlapPx > 0 ? overlapPx : 0;
  return sign * width * (1 - clamped) - sign * overlap;
}

const HORIZONTAL_OWNER =
  'input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-modal="true"], [data-horizontal-gesture], [data-list-media-track], [data-post-media-pager], [data-people-discover-photo-swipe], [data-people-deck-carousel-host], .swiper, .overflow-x-auto, .touch-pan-x';

export type TabSwipeScrollerSample = {
  touchAction: string;
  role: string;
};

/** Nearest scroll container at gesture start, not after the gesture ends. */
export function tabSwipeScrollerSample(target: EventTarget | null): TabSwipeScrollerSample {
  if (!(target instanceof Element) || typeof window === "undefined") {
    return { touchAction: "", role: "" };
  }
  let el: Element | null = target;
  while (el && el !== document.body) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    const overflowX = style.overflowX;
    if (
      overflowY === "auto" ||
      overflowY === "scroll" ||
      overflowX === "auto" ||
      overflowX === "scroll"
    ) {
      const role = el.getAttribute("data-people-feed-list")
        ? "people-feed-list"
        : el.getAttribute("data-people-duo-immersive")
          ? "people-duo"
          : el.getAttribute("data-vertical-scroll")
            ? "vertical-scroll"
            : el.getAttribute("data-tab") || "scroll";
      return { touchAction: style.touchAction || "auto", role };
    }
    el = el.parentElement;
  }
  return { touchAction: "", role: "" };
}

/** Touch-action of the nearest scroll container, sampled once at claim. */
export function tabSwipeScrollerTouchAction(target: EventTarget | null): string {
  return tabSwipeScrollerSample(target).touchAction;
}

export function tabSwipeBlockedByTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target.closest(HORIZONTAL_OWNER)) return true;
  let el: Element | null = target;
  while (el && el !== document.body) {
    const style = window.getComputedStyle(el);
    const overflowX = style.overflowX;
    if (
      (overflowX === "auto" || overflowX === "scroll") &&
      el.scrollWidth > el.clientWidth + 4
    ) {
      return true;
    }
    const touchAction = style.touchAction;
    if (touchAction === "none" || touchAction.includes("pan-x")) return true;
    el = el.parentElement;
  }
  return false;
}
