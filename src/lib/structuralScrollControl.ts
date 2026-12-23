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
  if (mode === "minimal-rails-off") return "Minimal Rails Off";
  if (mode === "minimal-post-observers-off") return "Minimal Post Observers Off";
  if (mode === "minimal-top-bar-off") return "Minimal — Top Bar Off";
  if (mode === "minimal-all-off") return "Minimal — All Off";
  if (mode === "host-inert") return "Real Host — Inert Home";
  if (mode === "home-route-inert") return "Home Route — Inert Feed";
  if (mode === "progressive-inert") return "ProgressiveFeed — Inert Items";
  if (mode === "all-off-inner-scroll") return "All Off — Inner Scroll";
  if (mode === "inert-cards") return "Inert Cards";
  if (mode === "flat-posts") return "Flat Posts";
  if (mode === "no-swiper") return "No Swiper";
  if (mode === "no-key-details-scroller") return "No Key Details Scroller";
  if (mode === "corrected-feed-media") return "Corrected Feed Media";
  if (mode === "corrected-feed-media-key-details-simplified") {
    return "Corrected Feed Media — Key Details Simplified";
  }
  if (mode === "corrected-feed-media-staged-append") {
    return "Corrected Feed Media — Staged Append";
  }
  if (mode === "corrected-feed-media-bounded-residency") {
    return "Corrected Feed Media — Bounded Media Residency";
  }
  if (mode === "original-swiper-feed") return "Original Swiper Feed";
  if (mode === "build-78-reference") return "Build 78 Reference";
  if (mode === "static-media-load-states") return "Static Media Load States";
  if (mode === "full-media-residency") return "Full Media Residency";
  if (mode === "document-scroll-home") return "Document Scroll Home";
  if (mode === "normal") return "Corrected Baseline";
  return "Normal Home";
}

function countBoundedOverflowSurfaces(
  root: ParentNode | Document,
  scroller: HTMLElement | null,
): number {
  const scope = root instanceof Document ? root : root;
  const panes = scope.querySelectorAll(
    "[data-tab], [data-structural-scroll-owner]",
  ).length;
  const rails = scroller
    ? scroller.querySelectorAll(".overflow-x-auto").length
    : 0;
  return panes + rails;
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
      (typeof document !== "undefined" ? "document" : "unknown"),
    viewportWidth: typeof window !== "undefined" ? window.innerWidth : 0,
    viewportHeight: typeof window !== "undefined" ? window.innerHeight : 0,
    contentHeight:
      scroller?.scrollHeight ??
      (typeof document !== "undefined"
        ? document.documentElement.scrollHeight
        : 0),
    clientHeight:
      scroller?.clientHeight ??
      (typeof window !== "undefined" ? window.innerHeight : 0),
    startOffset:
      scroller?.scrollTop ??
      (typeof window !== "undefined" ? window.scrollY : 0),
    placeholders: input.placeholders,
    rails: input.control === "bare" ? 0 : STRUCTURAL_RAIL_COUNT,
    retainedPanes: input.retainedPanes,
    overflowSurfaces:
      typeof document !== "undefined"
        ? countBoundedOverflowSurfaces(input.root ?? document, scroller)
        : 0,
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
