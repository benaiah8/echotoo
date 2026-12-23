/**
 * Experimental bounded image residency.
 * Ordinary production keeps admitted ProgressiveImage sources for the mount lifetime.
 * Build 76 Bounded Media Residency admits within about one viewport and may
 * release beyond about two viewports while the retained host is visible.
 * Full Media Residency is a separate diagnostic: nearby admission, release
 * beyond about 1.5 viewports, and release of hidden retained hosts.
 *
 * Distance is measured in CSS pixels against the visual viewport.
 * Admission and release use separate boundaries to avoid edge churn.
 * Offline sessions keep already-admitted sources.
 */

export const BOUNDED_MEDIA_ADMIT_VIEWPORTS = 1;
export const BOUNDED_MEDIA_RELEASE_VIEWPORTS = 2;
export const FULL_MEDIA_ADMIT_VIEWPORTS = 1;
export const FULL_MEDIA_RELEASE_VIEWPORTS = 1.5;

export type MediaResidencyPolicy = "sticky" | "bounded" | "full";

export function mediaResidencyPolicy(
  mode: string | undefined,
): MediaResidencyPolicy {
  if (mode === "full-media-residency") return "full";
  if (mode === "corrected-feed-media-bounded-residency") return "bounded";
  return "sticky";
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
  return policy === "full"
    ? FULL_MEDIA_RELEASE_VIEWPORTS
    : BOUNDED_MEDIA_RELEASE_VIEWPORTS;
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
