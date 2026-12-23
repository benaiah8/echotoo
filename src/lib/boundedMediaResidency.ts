/**
 * List-media residency.
 * Ordinary production admits nearby media, prepares a directional window
 * ahead of scroll, and releases distant sources with hysteresis.
 * Build 78 Reference keeps admitted sources for the mount lifetime.
 * Build 76 Bounded Media Residency and Full Media Residency remain
 * diagnostic policies with their earlier distances.
 *
 * Distance is measured in CSS pixels against the visual viewport.
 * Pane-owned feeds observe against the nearest overflow scroller.
 * Offline sessions keep already-admitted sources.
 */

export const BOUNDED_MEDIA_ADMIT_VIEWPORTS = 1;
export const BOUNDED_MEDIA_RELEASE_VIEWPORTS = 2;
export const FULL_MEDIA_ADMIT_VIEWPORTS = 1;
export const FULL_MEDIA_RELEASE_VIEWPORTS = 1.5;
export const PRODUCTION_MEDIA_ADMIT_VIEWPORTS = 1.2;
export const PRODUCTION_MEDIA_AHEAD_VIEWPORTS = 2.5;
export const PRODUCTION_MEDIA_RELEASE_VIEWPORTS = 3;

export type MediaResidencyPolicy = "sticky" | "bounded" | "full" | "production";

export function mediaResidencyPolicy(
  mode: string | undefined,
): MediaResidencyPolicy {
  if (mode === "build-78-reference") return "sticky";
  if (mode === "full-media-residency") return "full";
  if (mode === "corrected-feed-media-bounded-residency") return "bounded";
  return "production";
}

export function listMediaUsesBoundedResidency(
  mode: string | undefined,
): boolean {
  return mediaResidencyPolicy(mode) !== "sticky";
}

export function listMediaReleasesDistantPagerSlides(
  mode: string | undefined,
): boolean {
  const policy = mediaResidencyPolicy(mode);
  return policy === "production" || policy === "full";
}

export function boundedMediaAdmitDistancePx(
  viewportHeight: number,
  rootMarginPx = 200,
  admitViewports = BOUNDED_MEDIA_ADMIT_VIEWPORTS,
): number {
  const height = Math.max(0, viewportHeight);
  return Math.max(rootMarginPx, height * admitViewports);
}

export function boundedMediaReleaseDistancePx(
  viewportHeight: number,
  releaseViewports = BOUNDED_MEDIA_RELEASE_VIEWPORTS,
): number {
  return Math.max(0, viewportHeight) * releaseViewports;
}

export function mediaReleaseViewports(policy: MediaResidencyPolicy): number {
  if (policy === "production") return PRODUCTION_MEDIA_RELEASE_VIEWPORTS;
  if (policy === "full") return FULL_MEDIA_RELEASE_VIEWPORTS;
  return BOUNDED_MEDIA_RELEASE_VIEWPORTS;
}

export function distanceOutsideViewportPx(params: {
  top: number;
  bottom: number;
  viewportHeight: number;
}): number {
  const vh = Math.max(0, params.viewportHeight);
  if (params.bottom < 0) return -params.bottom;
  if (params.top > vh) return params.top - vh;
  return 0;
}

let lastListScrollTop = 0;
let listScrollDirectionValue: 1 | -1 = 1;
let listScrollDirectionInstalled = false;

export function noteListScrollPosition(scrollTop: number): void {
  if (scrollTop === lastListScrollTop) return;
  listScrollDirectionValue = scrollTop > lastListScrollTop ? 1 : -1;
  lastListScrollTop = scrollTop;
}

export function listScrollDirection(): 1 | -1 {
  return listScrollDirectionValue;
}

export function ensureListScrollDirectionListener(): void {
  if (listScrollDirectionInstalled || typeof document === "undefined") return;
  listScrollDirectionInstalled = true;
  document.addEventListener(
    "scroll",
    (event) => {
      const target = event.target;
      if (target instanceof HTMLElement) {
        noteListScrollPosition(target.scrollTop);
        return;
      }
      if (typeof window !== "undefined") {
        noteListScrollPosition(window.scrollY);
      }
    },
    { capture: true, passive: true },
  );
}

export function mediaIsAheadOfScroll(params: {
  top: number;
  bottom: number;
  viewportHeight: number;
  direction: 1 | -1;
}): boolean {
  if (params.direction > 0) return params.top > params.viewportHeight;
  return params.bottom < 0;
}

export function shouldAdmitProductionMedia(params: {
  distancePx: number;
  viewportHeight: number;
  ahead: boolean;
}): boolean {
  const height = Math.max(0, params.viewportHeight);
  if (params.distancePx <= height * PRODUCTION_MEDIA_ADMIT_VIEWPORTS) return true;
  return (
    params.ahead &&
    params.distancePx <= height * PRODUCTION_MEDIA_AHEAD_VIEWPORTS
  );
}

export function shouldReleaseProductionMedia(params: {
  distancePx: number;
  viewportHeight: number;
  online: boolean;
  hostPresented: boolean;
  currentlyAdmitted: boolean;
}): boolean {
  if (!params.currentlyAdmitted) return false;
  if (!params.online) return false;
  if (!params.hostPresented) return true;
  return (
    params.distancePx >
    boundedMediaReleaseDistancePx(
      params.viewportHeight,
      PRODUCTION_MEDIA_RELEASE_VIEWPORTS,
    )
  );
}

export function retainedHostAllowsMediaRelease(host: Element | null): boolean {
  if (!host || typeof window === "undefined") return true;
  const pane = host.closest("[data-tab]");
  if (!(pane instanceof HTMLElement)) return true;
  if (pane.hasAttribute("hidden")) return false;
  const style = window.getComputedStyle(pane);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return true;
}

/**
 * Nearest overflow scroller for media residency observation.
 * A retained pane clips IntersectionObserver against the viewport, so
 * pane-owned feeds must observe against the pane itself. Null means the
 * document owns vertical scrolling.
 */
export function mediaVerticalScrollRoot(
  node: Element | null,
): Element | null {
  if (!node || typeof window === "undefined") return null;
  let current: Element | null = node.parentElement;
  while (current) {
    if (current instanceof HTMLElement) {
      const overflowY = window.getComputedStyle(current).overflowY;
      if (overflowY === "auto" || overflowY === "scroll") return current;
    }
    current = current.parentElement;
  }
  return null;
}

/** True when the host and its retained pane / sub-tab wrappers are presented. */
export function mediaHostIsPresented(host: Element | null): boolean {
  if (!host || typeof window === "undefined") return false;
  let node: Element | null = host;
  while (node) {
    if (node instanceof HTMLElement) {
      if (node.hasAttribute("hidden")) return false;
      if (node.style.display === "none") return false;
      const style = window.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") {
        return false;
      }
    }
    node = node.parentElement;
  }
  return true;
}

export function shouldAdmitBoundedMedia(params: {
  distancePx: number;
  viewportHeight: number;
  rootMarginPx?: number;
}): boolean {
  return (
    params.distancePx <=
    boundedMediaAdmitDistancePx(params.viewportHeight, params.rootMarginPx)
  );
}

export function shouldReleaseBoundedMedia(params: {
  distancePx: number;
  viewportHeight: number;
  online: boolean;
  hostVisible: boolean;
  currentlyAdmitted: boolean;
  releaseViewports?: number;
}): boolean {
  if (!params.currentlyAdmitted) return false;
  if (!params.online) return false;
  if (!params.hostVisible) return false;
  return (
    params.distancePx >
    boundedMediaReleaseDistancePx(
      params.viewportHeight,
      params.releaseViewports ?? BOUNDED_MEDIA_RELEASE_VIEWPORTS,
    )
  );
}

export function shouldReleaseFullMedia(params: {
  distancePx: number;
  viewportHeight: number;
  online: boolean;
  hostPresented: boolean;
  currentlyAdmitted: boolean;
}): boolean {
  if (!params.currentlyAdmitted) return false;
  if (!params.online) return false;
  if (!params.hostPresented) return true;
  return (
    params.distancePx >
    boundedMediaReleaseDistancePx(
      params.viewportHeight,
      FULL_MEDIA_RELEASE_VIEWPORTS,
    )
  );
}
