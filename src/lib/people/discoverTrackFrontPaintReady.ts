/**
 * Discover photo-track front paint readiness (Phase 4E P0).
 * Pure helpers — no timers / Image() warmers.
 */

import { isMountedPhotoPaintReady } from "./peopleCandidateMediaPresentation";

/**
 * Whether the track should treat the incoming front path as paint-ready
 * without forcing an opacity-0 flash. Prefer a known-ready path (prior slot
 * onLoad) or a mounted complete img; failed paths stay unready.
 */
export function resolveDiscoverTrackFrontPaintReady(opts: {
  frontPath: string;
  failed: boolean;
  pathKnownReady: boolean;
  frontImg: HTMLImageElement | null;
}): boolean {
  if (!opts.frontPath || opts.failed) return false;
  if (opts.pathKnownReady) return true;
  return isMountedPhotoPaintReady(opts.frontImg);
}

/** Stable slot React key — slot + path only (never neighbors.current). */
export function discoverTrackSlotKey(slot: number, path: string): string {
  return `${slot}-${path}`;
}
