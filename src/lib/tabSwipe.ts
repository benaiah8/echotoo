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

/** The retained pane's scrollTop when that pane is the scrolling surface. */
export function retainedPaneScrollTop(tab: string): number {
  const pane = retainedPaneElement(tab);
  if (!pane) return typeof window === "undefined" ? 0 : window.scrollY;
  const overflowY = window.getComputedStyle(pane).overflowY;
  if (overflowY === "auto" || overflowY === "scroll") return pane.scrollTop;
  return window.scrollY;
}

export function scrollRetainedPaneToTop(tab: string): void {
  const pane = retainedPaneElement(tab);
  if (pane) pane.scrollTo({ top: 0, behavior: "smooth" });
  window.scrollTo({ top: 0, behavior: "smooth" });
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
/** Maximum fade of the outgoing page. The incoming page stays at full opacity. */
export const TAB_SWIPE_OUTGOING_OPACITY_DROP = 0.3;
/** Soft edge on the outgoing page. Zero at both gesture endpoints. */
export const TAB_SWIPE_EDGE_FEATHER_PX = 18;

export function tabSwipeOutgoingOpacity(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - TAB_SWIPE_OUTGOING_OPACITY_DROP * clamped;
}

export function tabSwipeEdgeFeatherPx(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  const px = TAB_SWIPE_EDGE_FEATHER_PX * Math.sin(Math.PI * clamped);
  return px < 0.5 ? 0 : px;
}

/** Directional alpha mask for the outgoing edge that faces the incoming page. */
export function tabSwipeEdgeMask(sign: 1 | -1, featherPx: number): string {
  if (featherPx < 0.5) return "";
  const edge = `${featherPx.toFixed(2)}px`;
  const direction = sign === 1 ? "to right" : "to left";
  return `linear-gradient(${direction}, #000 calc(100% - ${edge}), transparent)`;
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
  'input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-modal="true"], [data-horizontal-gesture], [data-people-discover-photo-swipe], [data-people-deck-carousel-host], .swiper, .overflow-x-auto, .touch-pan-x';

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
