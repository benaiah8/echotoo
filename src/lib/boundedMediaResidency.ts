/**
 * Experimental bounded image residency.
 * Ordinary production keeps admitted ProgressiveImage sources for the mount lifetime.
 * This helper is used only by the diagnostic Bounded Media Residency mode.
 *
 * Distance is measured in CSS pixels against the visual viewport.
 * Admission and release use separate boundaries to avoid edge churn.
 * Offline sessions keep already-admitted sources.
 */

export const BOUNDED_MEDIA_ADMIT_VIEWPORTS = 1;
export const BOUNDED_MEDIA_RELEASE_VIEWPORTS = 2;

export function boundedMediaAdmitDistancePx(
  viewportHeight: number,
  rootMarginPx = 200,
): number {
  const height = Math.max(0, viewportHeight);
  return Math.max(rootMarginPx, height * BOUNDED_MEDIA_ADMIT_VIEWPORTS);
}

export function boundedMediaReleaseDistancePx(viewportHeight: number): number {
  return Math.max(0, viewportHeight) * BOUNDED_MEDIA_RELEASE_VIEWPORTS;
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
}): boolean {
  if (!params.currentlyAdmitted) return false;
  if (!params.online) return false;
  if (!params.hostVisible) return false;
  return params.distancePx > boundedMediaReleaseDistancePx(params.viewportHeight);
}
