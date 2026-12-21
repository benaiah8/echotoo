/**
 * Temporary Build 69 structural scroll controls.
 * Diagnostic candidate only. Ordinary builds compile this path out.
 */

import { readDocumentBootMarker } from "./documentBootMarker";
import {
  getAppliedIsolationMode,
  isStructuralIsolationMode,
  noteControlGeometry,
  sampleMountedMedia,
  type IsolationMode,
} from "./iosStabilityDiagnostics";

export const STRUCTURAL_PLACEHOLDER_COUNT = 48;
export const STRUCTURAL_PLACEHOLDER_HEIGHT_PX = 220;
export const STRUCTURAL_RAIL_COUNT = 3;
export const STRUCTURAL_HEADER_RESERVE_PX = 66;

export const STRUCTURAL_CONTROL_PATH = "/ios-stability-structure";

export function structuralControlLabel(mode: IsolationMode): string {
  if (mode === "bare") return "A Bare overflow";
  if (mode === "shell") return "B Retained shell";
  if (mode === "chrome") return "C Shell with chrome";
  if (mode === "minimal") return "D Minimal Home";
  return "Normal Home";
}

function countOverflowSurfaces(root: ParentNode | Document): number {
  const nodes = root.querySelectorAll("*");
  let count = 0;
  nodes.forEach((node) => {
    if (!(node instanceof HTMLElement)) return;
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    const overflowX = style.overflowX;
    if (
      overflowY === "auto" ||
      overflowY === "scroll" ||
      overflowX === "auto" ||
      overflowX === "scroll"
    ) {
      count += 1;
    }
  });
  return count;
}

function activeTransform(node: Element | null): string {
  if (!(node instanceof HTMLElement)) return "none";
  const transform = window.getComputedStyle(node).transform;
  return transform && transform !== "none" ? transform : "none";
}

export function captureStructuralGeometry(input: {
  root: Element | null;
  scroller: HTMLElement | null;
  control: IsolationMode;
  chrome: string;
  retainedPanes: number;
  placeholders: number;
  feedScheduling: boolean;
  boundary: string;
}): void {
  const scroller = input.scroller;
  const media = sampleMountedMedia(input.root);
  const boot = readDocumentBootMarker();
  noteControlGeometry({
    boundary: input.boundary,
    control: input.control,
    appliedControl: getAppliedIsolationMode(),
    scrollOwner:
      scroller?.getAttribute("data-structural-scroll-owner") ||
      scroller?.getAttribute("data-tab") ||
      "unknown",
    viewportWidth: typeof window !== "undefined" ? window.innerWidth : 0,
    viewportHeight: typeof window !== "undefined" ? window.innerHeight : 0,
    contentHeight: scroller?.scrollHeight ?? 0,
    clientHeight: scroller?.clientHeight ?? 0,
    startOffset: scroller?.scrollTop ?? 0,
    placeholders: input.placeholders,
    rails: input.control === "bare" ? 0 : STRUCTURAL_RAIL_COUNT,
    retainedPanes: input.retainedPanes,
    overflowSurfaces:
      typeof document !== "undefined" ? countOverflowSurfaces(document) : 0,
    chrome: input.chrome,
    scrollerTransform: activeTransform(scroller),
    hostTransform: activeTransform(
      input.root instanceof Element
        ? input.root.querySelector("[data-structural-host]")
        : null,
    ),
    feedScheduling: input.feedScheduling,
    images: media.images,
    videos: media.videos,
    loaded: media.loaded,
    documentBoot: boot?.boot ?? 0,
    structural: isStructuralIsolationMode(input.control),
  });
}
