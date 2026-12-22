/**
 * Rail-level Event cover admission.
 * Distinguishes mounted card DOM from expensive image-source assignment.
 * Does not observe individual images.
 */

export const RAIL_MEDIA_VERTICAL_ROOT_MARGIN_PX = 480;
export const RAIL_MEDIA_HORIZONTAL_BUFFER_CARDS = 3;
export const RAIL_MEDIA_FALLBACK_STRIDE_PX = 252;

export type RailMediaWindow = {
  start: number;
  end: number;
};

export function railMediaHorizontalWindow(params: {
  scrollLeft: number;
  containerWidth: number;
  stridePx: number;
  itemCount: number;
  bufferCards?: number;
}): RailMediaWindow {
  const itemCount = Math.max(0, params.itemCount);
  if (itemCount === 0) return { start: 0, end: -1 };
  const stride = Math.max(1, params.stridePx || RAIL_MEDIA_FALLBACK_STRIDE_PX);
  const buffer = params.bufferCards ?? RAIL_MEDIA_HORIZONTAL_BUFFER_CARDS;
  const start = Math.max(
    0,
    Math.floor(Math.max(0, params.scrollLeft) / stride) - buffer,
  );
  const visible = Math.max(
    1,
    Math.ceil(Math.max(0, params.containerWidth) / stride) + 1,
  );
  const end = Math.min(itemCount - 1, start + visible + buffer * 2 - 1);
  return { start, end };
}

export function railCardAdmitsMedia(params: {
  hostVisible: boolean;
  railNearViewport: boolean;
  index: number;
  window: RailMediaWindow;
}): boolean {
  if (!params.hostVisible || !params.railNearViewport) return false;
  return params.index >= params.window.start && params.index <= params.window.end;
}

type RailMediaAdmissionCounters = {
  released: number;
  readmitted: number;
};

const counters: RailMediaAdmissionCounters = {
  released: 0,
  readmitted: 0,
};

export function noteRailMediaSourceRelease(): void {
  counters.released += 1;
}

export function noteRailMediaSourceReadmit(): void {
  counters.readmitted += 1;
}

export function readRailMediaAdmissionCounters(): RailMediaAdmissionCounters {
  return { released: counters.released, readmitted: counters.readmitted };
}
