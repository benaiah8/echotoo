/**
 * Temporary iOS TestFlight stability diagnostics.
 * No-ops unless the diagnostic candidate flag is compiled in.
 * Does not record tokens, user ids, captions, locations, or media URLs.
 */

import { EchoStabilityDiagnostics } from "../plugins/echoStabilityDiagnostics";
import type { StabilityEvent, StabilitySnapshot } from "../plugins/echoStabilityDiagnostics";
import { sanitizeCrashText } from "./clientCrashSanitize";
import {
  appliedListMediaImplementation,
  registerCorrectedListMediaIsolationReader,
} from "./correctedListMedia";
import { readActiveSocialAttentionSubscriptions } from "./social/socialActionAttention";
import { readDocumentBootMarker } from "./documentBootMarker";
import { getTabSlide } from "./tabSlideSession";
import { readRailMediaAdmissionCounters } from "./railMediaAdmission";
import { readListCardDetachedPreloadStarts } from "./listCardDetachedPreload";
import { readListMediaAdmissionStats } from "./listMediaAdmissionQueue";
import { listWrapperUsesRestingTransform } from "./listItemPresentationClass";
import {
  distanceOutsideViewportPx,
  mediaHostIsPresented,
  mediaResidencyPolicy,
  PRODUCTION_MEDIA_RELEASE_VIEWPORTS,
} from "./boundedMediaResidency";

export const IOS_STABILITY_DIAGNOSTICS_ENABLED =
  typeof __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__ !== "undefined" &&
  __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__ === true;

const FLUSH_MS = 2000;
const MAX_QUEUE = 24;
const SENSITIVE_KEY =
  /token|password|secret|authorization|email|phone|caption|latitude|longitude|userid|user_id/i;

let started = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let queue: StabilityEvent[] = [];
let lastFeedSummary = "";
let isolationReady = !IOS_STABILITY_DIAGNOSTICS_ENABLED;
let appliedIsolationMode: IsolationMode = "normal";
let reducedInstrumentation = false;
let flushInFlight = false;
let flushAgain = false;
const isolationWaiters: Array<() => void> = [];
let lastMountedPopulation = 0;
let lastContinuation = false;
let lastPrune = false;
let lastScrollSummary: Record<string, string | number | boolean> | null = null;
let scrollStartedSurfaces = new Set<string>();

export type IsolationMode =
  | "normal"
  | "minimal"
  | "minimal-rails-off"
  | "minimal-post-observers-off"
  | "minimal-top-bar-off"
  | "minimal-all-off"
  | "host-inert"
  | "home-route-inert"
  | "progressive-inert"
  | "all-off-inner-scroll"
  | "inert-cards"
  | "flat-posts"
  | "no-swiper"
  | "no-key-details-scroller"
  | "corrected-feed-media"
  | "corrected-feed-media-key-details-simplified"
  | "corrected-feed-media-staged-append"
  | "corrected-feed-media-bounded-residency"
  | "original-swiper-feed"
  | "build-78-reference"
  | "static-media-load-states"
  | "full-media-residency"
  | "document-scroll-home"
  | "bare"
  | "shell"
  | "chrome";

export function isStructuralIsolationMode(
  mode: string | undefined,
): mode is "bare" | "shell" | "chrome" {
  return mode === "bare" || mode === "shell" || mode === "chrome";
}

export function isMinimalMediaIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    mode === "minimal" ||
    mode === "minimal-rails-off" ||
    mode === "minimal-post-observers-off" ||
    mode === "minimal-top-bar-off" ||
    mode === "minimal-all-off" ||
    mode === "home-route-inert" ||
    mode === "progressive-inert" ||
    mode === "all-off-inner-scroll" ||
    mode === "inert-cards" ||
    mode === "flat-posts" ||
    mode === "no-swiper" ||
    mode === "no-key-details-scroller"
  );
}

export function isHostInertIsolationMode(mode: string | undefined): boolean {
  return mode === "host-inert";
}

export function isHomeRouteInertIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "home-route-inert";
}

export function isProgressiveInertIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "progressive-inert" || mode === "inert-cards";
}

export function isInertCardsIsolationMode(mode: string | undefined): boolean {
  return mode === "inert-cards" || mode === "progressive-inert";
}

export function isFlatPostsIsolationMode(mode: string | undefined): boolean {
  return mode === "flat-posts";
}

export function isNoSwiperIsolationMode(mode: string | undefined): boolean {
  return mode === "flat-posts" || mode === "no-swiper";
}

export function isNoKeyDetailsScrollerIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    mode === "flat-posts" ||
    mode === "no-key-details-scroller" ||
    mode === "corrected-feed-media-key-details-simplified"
  );
}

export function isCorrectedFeedMediaFamilyIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    mode === "corrected-feed-media" ||
    mode === "corrected-feed-media-key-details-simplified" ||
    mode === "corrected-feed-media-staged-append" ||
    mode === "corrected-feed-media-bounded-residency" ||
    mode === "build-78-reference" ||
    mode === "static-media-load-states" ||
    mode === "full-media-residency" ||
    mode === "document-scroll-home" ||
    mode === "normal"
  );
}

export function isKeyDetailsSimplifiedIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "corrected-feed-media-key-details-simplified";
}

export function isStagedAppendIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "corrected-feed-media-staged-append";
}

export function isBoundedMediaResidencyIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "corrected-feed-media-bounded-residency";
}

export function isFullMediaResidencyIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "full-media-residency";
}

export function isListMediaResidencyIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    isBoundedMediaResidencyIsolationMode(mode) ||
    isFullMediaResidencyIsolationMode(mode)
  );
}

export function isBuild78ReferenceIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "build-78-reference";
}

export function isStaticMediaLoadStatesIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "static-media-load-states";
}

export function isDocumentScrollHomeIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "document-scroll-home";
}

export function appliedMediaResidencyMode(
  mode: string | undefined = getAppliedIsolationMode(),
):
  | "sticky-mount"
  | "bounded-viewport-release"
  | "full-viewport-release"
  | "production-viewport-release" {
  const policy = mediaResidencyPolicy(mode);
  if (policy === "full") return "full-viewport-release";
  if (policy === "bounded") return "bounded-viewport-release";
  if (policy === "sticky") return "sticky-mount";
  return "production-viewport-release";
}

export function appliedDetachedPreloadPolicy(
  mode: string | undefined = getAppliedIsolationMode(),
): "legacy-list-card" | "mounted-media-owns" {
  return isBuild78ReferenceIsolationMode(mode)
    ? "legacy-list-card"
    : "mounted-media-owns";
}

export function appliedMediaPlaceholderAnimationPolicy(
  mode: string | undefined = getAppliedIsolationMode(),
): "animated" | "static" {
  return isStaticMediaLoadStatesIsolationMode(mode) ? "static" : "animated";
}

export function appliedHomeScrollOwnerPolicy(
  mode: string | undefined = getAppliedIsolationMode(),
): "retained-pane" | "document" {
  return isDocumentScrollHomeIsolationMode(mode) ? "document" : "retained-pane";
}

export function appliedContinuationStagedPresentationMode(
  mode: string | undefined = getAppliedIsolationMode(),
): "home-default" | "continuation-three" {
  return isStagedAppendIsolationMode(mode)
    ? "continuation-three"
    : "home-default";
}

export function isSharedPostIsolationMode(mode: string | undefined): boolean {
  return (
    mode === "inert-cards" ||
    mode === "flat-posts" ||
    mode === "no-swiper" ||
    mode === "no-key-details-scroller" ||
    mode === "minimal-all-off"
  );
}

export function isHomeInnerScrollIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "all-off-inner-scroll";
}

export function isHomeAllOffFamilyIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    mode === "minimal-all-off" ||
    mode === "home-route-inert" ||
    mode === "progressive-inert" ||
    mode === "all-off-inner-scroll" ||
    mode === "inert-cards" ||
    mode === "flat-posts" ||
    mode === "no-swiper" ||
    mode === "no-key-details-scroller"
  );
}

export function isHomeRailsOffIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    mode === "minimal-rails-off" || isHomeAllOffFamilyIsolationMode(mode)
  );
}

export function isHomePostObserversOffIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    mode === "minimal-post-observers-off" ||
    isHomeAllOffFamilyIsolationMode(mode)
  );
}

export function isHomeTopBarOffIsolationMode(
  mode: string | undefined,
): boolean {
  return (
    mode === "minimal-top-bar-off" || isHomeAllOffFamilyIsolationMode(mode)
  );
}

export function isHomeAttentionOffIsolationMode(
  mode: string | undefined,
): boolean {
  return isHomeAllOffFamilyIsolationMode(mode);
}

function safeIsolationMode(mode: string | undefined): IsolationMode {
  if (
    mode === "minimal" ||
    mode === "minimal-rails-off" ||
    mode === "minimal-post-observers-off" ||
    mode === "minimal-top-bar-off" ||
    mode === "minimal-all-off" ||
    mode === "host-inert" ||
    mode === "home-route-inert" ||
    mode === "progressive-inert" ||
    mode === "all-off-inner-scroll" ||
    mode === "inert-cards" ||
    mode === "flat-posts" ||
    mode === "no-swiper" ||
    mode === "no-key-details-scroller" ||
    mode === "corrected-feed-media" ||
    mode === "corrected-feed-media-key-details-simplified" ||
    mode === "corrected-feed-media-staged-append" ||
    mode === "corrected-feed-media-bounded-residency" ||
    mode === "original-swiper-feed" ||
    mode === "build-78-reference" ||
    mode === "static-media-load-states" ||
    mode === "full-media-residency" ||
    mode === "document-scroll-home" ||
    mode === "bare" ||
    mode === "shell" ||
    mode === "chrome"
  ) {
    return mode;
  }
  return "normal";
}

export function getAppliedIsolationMode(): IsolationMode {
  return IOS_STABILITY_DIAGNOSTICS_ENABLED ? appliedIsolationMode : "normal";
}

registerCorrectedListMediaIsolationReader(
  () => (IOS_STABILITY_DIAGNOSTICS_ENABLED ? getAppliedIsolationMode() : "normal"),
  () => IOS_STABILITY_DIAGNOSTICS_ENABLED,
);

export function isolationModeReady(): boolean {
  return isolationReady;
}

export function onIsolationModeReady(listener: () => void): () => void {
  if (isolationReady) {
    listener();
    return () => {};
  }
  isolationWaiters.push(listener);
  return () => {
    const index = isolationWaiters.indexOf(listener);
    if (index >= 0) isolationWaiters.splice(index, 1);
  };
}

function markIsolationReady(mode: IsolationMode): void {
  appliedIsolationMode = mode;
  isolationReady = true;
  const waiters = isolationWaiters.splice(0);
  for (const waiter of waiters) waiter();
}

async function restoreIsolationMode(): Promise<void> {
  if (!enabled()) {
    markIsolationReady("normal");
    return;
  }
  try {
    const snapshot = await EchoStabilityDiagnostics.getSnapshot();
    const mode = safeIsolationMode(snapshot.selectedMode);
    reducedInstrumentation = snapshot.reducedInstrumentation === true;
    markIsolationReady(mode);
    await EchoStabilityDiagnostics.confirmIsolationMode({ mode });
  } catch {
    markIsolationReady("normal");
  }
}

export function getReducedInstrumentation(): boolean {
  return IOS_STABILITY_DIAGNOSTICS_ENABLED ? reducedInstrumentation : false;
}

export async function selectReducedInstrumentation(
  enabledFlag: boolean,
): Promise<void> {
  if (!enabled()) return;
  reducedInstrumentation = enabledFlag === true;
  await EchoStabilityDiagnostics.setReducedInstrumentation({
    enabled: reducedInstrumentation,
  });
}

export async function selectIsolationMode(mode: IsolationMode): Promise<void> {
  if (!enabled()) return;
  const next = safeIsolationMode(mode);
  await flushStabilityEvents();
  await EchoStabilityDiagnostics.setIsolationMode({ mode: next });
  noteStability(
    "diagnostic_reload",
    { selectedMode: next, selectedControl: next },
    true,
  );
  await flushStabilityEvents();
  if (typeof window !== "undefined") window.location.reload();
}

function enabled(): boolean {
  return IOS_STABILITY_DIAGNOSTICS_ENABLED;
}

function sanitizeDetail(
  detail?: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  if (!detail) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(detail).slice(0, 56)) {
    if (SENSITIVE_KEY.test(key)) continue;
    if (typeof value === "string") out[key] = sanitizeCrashText(value).slice(0, 160);
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
  }
  return out;
}

function enqueue(kind: string, detail?: Record<string, unknown>, critical = false): void {
  if (!enabled()) return;
  queue.push({
    t: Date.now(),
    kind: kind.slice(0, 48),
    detail: sanitizeDetail(detail),
  });
  if (queue.length > MAX_QUEUE) {
    queue = queue.slice(-MAX_QUEUE);
  }
  if (critical) {
    void flushStabilityEvents();
    return;
  }
  if (flushTimer != null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushStabilityEvents();
  }, FLUSH_MS);
}

export async function flushStabilityEvents(): Promise<void> {
  if (!enabled() || queue.length === 0) return;
  if (flushInFlight) {
    flushAgain = true;
    return;
  }
  flushInFlight = true;
  const batch = queue;
  queue = [];
  try {
    await EchoStabilityDiagnostics.recordEvents({ events: batch });
  } catch {
    // Persistence failure must not recurse into error logging.
  } finally {
    flushInFlight = false;
    if (flushAgain) {
      flushAgain = false;
      void flushStabilityEvents();
    }
  }
}

export function noteStability(
  kind: string,
  detail?: Record<string, unknown>,
  critical = false,
): void {
  enqueue(kind, detail, critical);
}

export function sampleMountedMedia(root: Element | null): {
  images: number;
  videos: number;
  players: number;
  eager: number;
  deferred: number;
  nativeIos: boolean;
  maxNaturalWidth: number;
  maxNaturalHeight: number;
  loaded: number;
  sourced: number;
  railImages: number;
  railSourcedImages: number;
  railWithheldImages: number;
  railInstances: number;
  nearRails: number;
  distantRails: number;
  sameSourceDuplicatePresentation: number;
  listSourcedImages: number;
  releasedRailSources: number;
  readmittedRailSources: number;
  imageDeliveryPolicy: string;
  decodedPixels: number;
  geometryApprox: number;
  distantSourcedImages: number;
  hiddenHostSourcedImages: number;
} {
  const empty = {
    images: 0,
    videos: 0,
    players: 0,
    eager: 0,
    deferred: 0,
    nativeIos: false,
    maxNaturalWidth: 0,
    maxNaturalHeight: 0,
    loaded: 0,
    sourced: 0,
    railImages: 0,
    railSourcedImages: 0,
    railWithheldImages: 0,
    railInstances: 0,
    nearRails: 0,
    distantRails: 0,
    sameSourceDuplicatePresentation: 0,
    listSourcedImages: 0,
    releasedRailSources: 0,
    readmittedRailSources: 0,
    imageDeliveryPolicy: "direct-object-v1",
    decodedPixels: 0,
    geometryApprox: 0,
    distantSourcedImages: 0,
    hiddenHostSourcedImages: 0,
  };
  if (!enabled() || !root) return empty;
  const images = root.querySelectorAll("img");
  let eager = 0;
  let deferred = 0;
  let loaded = 0;
  let sourced = 0;
  let maxNaturalWidth = 0;
  let maxNaturalHeight = 0;
  let decodedPixels = 0;
  let distantSourcedImages = 0;
  let hiddenHostSourcedImages = 0;
  const viewportHeight =
    typeof window !== "undefined" ? window.innerHeight : 0;
  images.forEach((image) => {
    if (image.getAttribute("loading") === "lazy") deferred += 1;
    else eager += 1;
    const src = image.getAttribute("src");
    const hasSrc = Boolean(src && src.trim() !== "");
    if (hasSrc) sourced += 1;
    if (hasSrc && !mediaHostIsPresented(image)) hiddenHostSourcedImages += 1;
    if (hasSrc && typeof window !== "undefined") {
      const rect = image.getBoundingClientRect();
      if (
        distanceOutsideViewportPx({
          top: rect.top,
          bottom: rect.bottom,
          viewportHeight,
        }) >
        viewportHeight * PRODUCTION_MEDIA_RELEASE_VIEWPORTS
      ) {
        distantSourcedImages += 1;
      }
    }
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      loaded += 1;
      decodedPixels += image.naturalWidth * image.naturalHeight;
    }
    if (image.naturalWidth > maxNaturalWidth) maxNaturalWidth = image.naturalWidth;
    if (image.naturalHeight > maxNaturalHeight) maxNaturalHeight = image.naturalHeight;
  });
  const videos = root.querySelectorAll("video").length;
  const railShells = root.querySelectorAll("[data-hangout-rail-card-shell]");
  let railSourcedImages = 0;
  let railWithheldImages = 0;
  railShells.forEach((shell) => {
    const admitted = shell.querySelector('[data-rail-media-admitted="true"]');
    const withheld = shell.querySelector('[data-rail-media-admitted="false"]');
    const src = admitted?.getAttribute("src");
    if (src && src.trim() !== "") railSourcedImages += 1;
    else if (withheld) railWithheldImages += 1;
  });
  const rails = root.querySelectorAll("[data-home-event-rail]");
  let nearRails = 0;
  let distantRails = 0;
  rails.forEach((rail) => {
    if (rail.getAttribute("data-rail-media-near") === "false") distantRails += 1;
    else nearRails += 1;
  });
  let sameSourceDuplicatePresentation = 0;
  root.querySelectorAll('[data-progressive-same-source="true"]').forEach((node) => {
    if (node.querySelectorAll("img").length > 1) {
      sameSourceDuplicatePresentation += 1;
    }
  });
  let listSourcedImages = 0;
  root.querySelectorAll("[data-progressive-layout] img").forEach((image) => {
    const src = image.getAttribute("src");
    if (src && src.trim() !== "") listSourcedImages += 1;
  });
  const railCounters = readRailMediaAdmissionCounters();
  return {
    images: images.length,
    videos,
    players: videos,
    eager,
    deferred,
    nativeIos:
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("native-ios"),
    maxNaturalWidth,
    maxNaturalHeight,
    loaded,
    sourced,
    railImages: root.querySelectorAll("[data-hangout-rail-card-shell] img").length,
    railSourcedImages,
    railWithheldImages,
    railInstances: rails.length,
    nearRails,
    distantRails,
    sameSourceDuplicatePresentation,
    listSourcedImages,
    releasedRailSources: railCounters.released,
    readmittedRailSources: railCounters.readmitted,
    imageDeliveryPolicy: "direct-object-v1",
    decodedPixels,
    geometryApprox: root.querySelectorAll('[data-home-minimal-geometry="approx"]')
      .length,
    distantSourcedImages,
    hiddenHostSourcedImages,
  };
}

export function sampleHomeSubsystemAdmission(root: Element | null): {
  mountedPosts: number;
  mountedRails: number;
  mountedHangoutCards: number;
  railPlaceholders: number;
  railsSuppressed: boolean;
  postObserversSuppressed: boolean;
  topBarSuppressed: boolean;
  attentionSuppressed: boolean;
  attentionSubscriptions: number;
  mediaSuppressed: boolean;
  topBarMounted: number;
  inertItems: number;
  hostInertMounted: number;
  innerScrollMounted: number;
  progressiveFeedMounted: number;
  swiperRoots: number;
  listSwiperRoots: number;
  directSingleMediaFrames: number;
    listMediaTracks: number;
    postMediaPagers: number;
  publishedMediaSurfaces: number;
  legacyMediaCarousels: number;
  listVideoPlayers: number;
  listImages: number;
  keyDetailsScrollers: number;
  keyDetailsObservers: number;
  keyDetailsFlat: number;
  staticMediaFrames: number;
  horizontalOverflow: number;
  homeParked: number;
} {
  const mode = getAppliedIsolationMode();
  const empty = {
    mountedPosts: 0,
    mountedRails: 0,
    mountedHangoutCards: 0,
    railPlaceholders: 0,
    railsSuppressed: isHomeRailsOffIsolationMode(mode),
    postObserversSuppressed: isHomePostObserversOffIsolationMode(mode),
    topBarSuppressed: isHomeTopBarOffIsolationMode(mode),
    attentionSuppressed: isHomeAttentionOffIsolationMode(mode),
    attentionSubscriptions: readActiveSocialAttentionSubscriptions(),
    mediaSuppressed: isMinimalMediaIsolationMode(mode),
    topBarMounted: 0,
    inertItems: 0,
    hostInertMounted: 0,
    innerScrollMounted: 0,
    progressiveFeedMounted: 0,
    swiperRoots: 0,
    listSwiperRoots: 0,
    directSingleMediaFrames: 0,
    listMediaTracks: 0,
    postMediaPagers: 0,
    publishedMediaSurfaces: 0,
    legacyMediaCarousels: 0,
    listVideoPlayers: 0,
    listImages: 0,
    keyDetailsScrollers: 0,
    keyDetailsObservers: 0,
    keyDetailsFlat: 0,
    staticMediaFrames: 0,
    horizontalOverflow: 0,
    homeParked: 0,
  };
  if (!enabled() || !root) return empty;
  return {
    ...empty,
    mountedPosts: root.querySelectorAll("article").length,
    mountedRails: root.querySelectorAll("[data-home-event-rail]").length,
    mountedHangoutCards: root.querySelectorAll("[data-hangout-rail-card-shell]")
      .length,
    railPlaceholders: root.querySelectorAll("[data-home-rail-placeholder]")
      .length,
    topBarMounted: root.querySelectorAll('[data-home-top-bar="live"]').length,
    inertItems: root.querySelectorAll("[data-home-inert-item]").length,
    hostInertMounted: root.querySelectorAll("[data-home-host-inert]").length,
    innerScrollMounted: root.querySelectorAll("[data-home-inner-scroll]").length,
    progressiveFeedMounted: root.querySelectorAll("[data-progressive-feed]")
      .length,
    swiperRoots: root.querySelectorAll(".swiper").length,
    listSwiperRoots: root.querySelectorAll(
      '[data-published-media-surface] .swiper, [data-media-carousel-root] .swiper',
    ).length,
    directSingleMediaFrames: root.querySelectorAll(
      '[data-list-media-single="true"]',
    ).length,
    listMediaTracks: root.querySelectorAll("[data-list-media-track]").length,
    postMediaPagers: root.querySelectorAll("[data-post-media-pager]").length,
    publishedMediaSurfaces: root.querySelectorAll("[data-published-media-surface]")
      .length,
    legacyMediaCarousels: root.querySelectorAll("[data-media-carousel-root]")
      .length,
    listVideoPlayers: root.querySelectorAll(
      "[data-published-media-surface] video",
    ).length,
    listImages: root.querySelectorAll(
      "[data-published-media-surface] img, [data-media-carousel-root] img",
    ).length,
    keyDetailsScrollers: root.querySelectorAll(
      '[data-key-details-scroller="true"]',
    ).length,
    keyDetailsObservers: root.querySelectorAll(
      '[data-key-details-observer="true"]',
    ).length,
    keyDetailsFlat: root.querySelectorAll("[data-key-details-flat]").length,
    staticMediaFrames: root.querySelectorAll("[data-diagnostic-static-media]")
      .length,
    horizontalOverflow: root.querySelectorAll(".overflow-x-auto").length,
    homeParked: document.querySelectorAll("[data-home-parked]").length,
  };
}

export function noteHomeSubsystemAdmission(
  root: Element | null,
  boundary: string,
): void {
  if (!enabled()) return;
  const admission = sampleHomeSubsystemAdmission(root);
  noteStability(
    "home_subsystem",
    {
      boundary,
      appliedMode: getAppliedIsolationMode(),
      appliedControl: getAppliedIsolationMode(),
      listMediaImplementation: appliedListMediaImplementation(),
      mediaResidencyMode: appliedMediaResidencyMode(),
      continuationStagedPresentationMode:
        appliedContinuationStagedPresentationMode(),
      ...admission,
    },
    true,
  );
}

/** One compact summary per settled native pager movement. No URLs or post ids. */
export function notePostMediaPager(detail: {
  source: string;
  requestedIndex: number;
  settledIndex: number;
  visibleAgrees: boolean;
  pagerCount: number;
}): void {
  if (!enabled()) return;
  noteStability(
    "post_media_pager",
    {
      source: detail.source,
      requestedIndex: detail.requestedIndex,
      settledIndex: detail.settledIndex,
      visibleAgrees: detail.visibleAgrees,
      pagerCount: detail.pagerCount,
      pagerSlideCount: detail.pagerCount,
      listMediaImplementation: appliedListMediaImplementation(),
    },
    false,
  );
}

/** One compact summary per completed list-media gesture. No URLs or post ids. */
export function noteListMediaGesture(detail: {
  outcome: string;
  axis?: string;
  phase?: string;
  startIndex: number;
  intendedDestination: number;
  committedIndex: number;
  snap?: string;
  cancelReason?: string;
  unexpectedCaptureLoss?: boolean;
  settleFallback?: boolean;
  settleMs?: number;
  captureHeld?: boolean;
  prepareAdjacent?: boolean;
  nearViewport?: boolean;
  autoplayConflict?: boolean;
}): void {
  if (!enabled()) return;
  noteStability(
    "list_media_gesture",
    {
      outcome: detail.outcome,
      axis: detail.axis ?? "",
      phase: detail.phase ?? "",
      startIndex: detail.startIndex,
      intendedDestination: detail.intendedDestination,
      committedIndex: detail.committedIndex,
      snap: detail.snap ?? "",
      cancelReason: detail.cancelReason ?? "",
      unexpectedCaptureLoss: detail.unexpectedCaptureLoss === true,
      settleFallback: detail.settleFallback === true,
      settleMs: detail.settleMs ?? 0,
      captureHeld: detail.captureHeld === true,
      prepareAdjacent: detail.prepareAdjacent === true,
      nearViewport: detail.nearViewport === true,
      autoplayConflict: detail.autoplayConflict === true,
    },
    false,
  );
}

export function noteFeedStability(detail: {
  feed: string;
  mounted?: number;
  generation?: number;
  offset?: number;
  prune?: boolean;
  continuation?: "start" | "complete";
  refresh?: string;
  emptyDelivery?: boolean;
  recovery?: string;
  settled?: boolean;
  scrollTopBefore?: number;
  scrollTopAfter?: number;
  paneHeight?: number;
  images?: number;
  videos?: number;
  players?: number;
  eager?: number;
  deferred?: number;
  nativeIos?: boolean;
  source?: string;
  maxNaturalWidth?: number;
  maxNaturalHeight?: number;
  loaded?: number;
  sourced?: number;
  railImages?: number;
  railSourcedImages?: number;
  railWithheldImages?: number;
  railInstances?: number;
  nearRails?: number;
  distantRails?: number;
  sameSourceDuplicatePresentation?: number;
  listSourcedImages?: number;
  releasedRailSources?: number;
  readmittedRailSources?: number;
  imageDeliveryPolicy?: string;
  mountedPosts?: number;
  postMediaPagers?: number;
  listSwiperRoots?: number;
  directSingleMediaFrames?: number;
  keyDetailsScrollers?: number;
  keyDetailsObservers?: number;
  keyDetailsFlat?: number;
  listImages?: number;
  listVideoPlayers?: number;
  mediaResidencyMode?: string;
  continuationStagedPresentationMode?: string;
  decodedPixels?: number;
  decodedBytesEstimate?: number;
  appliedMode?: string;
  geometryApprox?: number;
  detachedPreloadPolicy?: string;
  listCardDetachedPreloadStarts?: number;
  mediaPlaceholderAnimationPolicy?: string;
  homeScrollOwnerPolicy?: string;
  distantSourcedImages?: number;
  hiddenHostSourcedImages?: number;
  wrapperTransformPolicy?: string;
  admissionQueueDepth?: number;
  activePreparations?: number;
  admissionGranted?: number;
  admissionSettled?: number;
  admissionLoaded?: number;
  admissionFailed?: number;
  admissionCanceled?: number;
  admissionDeduped?: number;
  admissionDropped?: number;
  admissionMaxActive?: number;
  domNodes?: number;
}): void {
  lastFeedSummary = `${detail.feed}:${detail.mounted ?? 0}`;
  if (typeof detail.mounted === "number") lastMountedPopulation = detail.mounted;
  if (detail.continuation) lastContinuation = true;
  if (detail.prune === true) lastPrune = true;
  noteStability(
    "feed_state",
    detail,
    detail.prune === true ||
      detail.recovery != null ||
      detail.settled === true,
  );
}

export function readLastFeedSummary(): string {
  return lastFeedSummary;
}

/** Bounded population snapshot. Counts DOM nodes; decoded pixels are not process memory. */
export function noteFeedPopulationSnapshot(
  root: Element | null,
  detail: {
    feed: string;
    mounted?: number;
    source: string;
    settled?: boolean;
    continuation?: "start" | "complete";
  },
): void {
  if (!enabled()) return;
  const media = sampleMountedMedia(root);
  const admission = sampleHomeSubsystemAdmission(root);
  noteFeedStability({
    feed: detail.feed,
    mounted: detail.mounted ?? admission.mountedPosts,
    settled: detail.settled ?? true,
    source: detail.source,
    continuation: detail.continuation,
    images: media.images,
    videos: media.videos,
    players: media.players,
    eager: media.eager,
    deferred: media.deferred,
    nativeIos: media.nativeIos,
    maxNaturalWidth: media.maxNaturalWidth,
    maxNaturalHeight: media.maxNaturalHeight,
    loaded: media.loaded,
    sourced: media.sourced,
    railImages: media.railImages,
    railSourcedImages: media.railSourcedImages,
    railWithheldImages: media.railWithheldImages,
    railInstances: media.railInstances,
    nearRails: media.nearRails,
    distantRails: media.distantRails,
    sameSourceDuplicatePresentation: media.sameSourceDuplicatePresentation,
    listSourcedImages: media.listSourcedImages,
    releasedRailSources: media.releasedRailSources,
    readmittedRailSources: media.readmittedRailSources,
    imageDeliveryPolicy: media.imageDeliveryPolicy,
    decodedPixels: media.decodedPixels,
    decodedBytesEstimate: media.decodedPixels * 4,
    appliedMode: getAppliedIsolationMode(),
    detachedPreloadPolicy: appliedDetachedPreloadPolicy(),
    listCardDetachedPreloadStarts: readListCardDetachedPreloadStarts(),
    mediaPlaceholderAnimationPolicy: appliedMediaPlaceholderAnimationPolicy(),
    homeScrollOwnerPolicy: appliedHomeScrollOwnerPolicy(),
    distantSourcedImages: media.distantSourcedImages,
    hiddenHostSourcedImages: media.hiddenHostSourcedImages,
    wrapperTransformPolicy: listWrapperUsesRestingTransform(
      getAppliedIsolationMode(),
    )
      ? "resting-translate"
      : "opacity-rest",
    admissionQueueDepth: readListMediaAdmissionStats().queueDepth,
    activePreparations: readListMediaAdmissionStats().activePreparations,
    admissionGranted: readListMediaAdmissionStats().granted,
    admissionSettled: readListMediaAdmissionStats().settled,
    admissionLoaded: readListMediaAdmissionStats().loaded,
    admissionFailed: readListMediaAdmissionStats().failed,
    admissionCanceled: readListMediaAdmissionStats().canceled,
    admissionDeduped: readListMediaAdmissionStats().deduped,
    admissionDropped: readListMediaAdmissionStats().dropped,
    admissionMaxActive: readListMediaAdmissionStats().maxActive,
    domNodes: root ? root.querySelectorAll("*").length : 0,
    geometryApprox: media.geometryApprox,
    mountedPosts: admission.mountedPosts,
    postMediaPagers: admission.postMediaPagers,
    listSwiperRoots: admission.listSwiperRoots,
    directSingleMediaFrames: admission.directSingleMediaFrames,
    keyDetailsScrollers: admission.keyDetailsScrollers,
    keyDetailsObservers: admission.keyDetailsObservers,
    keyDetailsFlat: admission.keyDetailsFlat,
    listImages: admission.listImages,
    listVideoPlayers: admission.listVideoPlayers,
    mediaResidencyMode: appliedMediaResidencyMode(),
    continuationStagedPresentationMode:
      appliedContinuationStagedPresentationMode(),
  });
}

type ScrollSession = {
  feed: string;
  pane: string;
  startedAt: number;
  lastAt: number;
  lastTop: number;
  lastPersistAt: number;
  direction: "up" | "down" | "none";
  peakVelocity: number;
  distance: number;
  directionChanges: number;
};

let scrollSession: ScrollSession | null = null;
let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;
const SCROLL_SAMPLE_MIN_MS = 48;
const SCROLL_PERSIST_MS = 800;
const SCROLL_IDLE_MS = 180;

function persistScrollSession(reason: string, critical: boolean): void {
  if (!scrollSession) return;
  const durationMs = Math.max(0, Math.round(scrollSession.lastAt - scrollSession.startedAt));
  const detail = {
    feed: scrollSession.feed,
    pane: scrollSession.pane,
    direction: scrollSession.direction,
    peakVelocity: Math.round(scrollSession.peakVelocity),
    distance: Math.round(scrollSession.distance),
    directionChanges: scrollSession.directionChanges,
    durationMs,
    mounted: lastMountedPopulation,
    continuation: lastContinuation,
    prune: lastPrune,
    selectedMode: appliedIsolationMode,
    appliedMode: appliedIsolationMode,
    appliedControl: appliedIsolationMode,
    reason,
    velocityEstimate: true,
    reducedInstrumentation,
  };
  lastScrollSummary = detail;
  noteStability("scroll_session", detail, critical);
}

export function noteHomeScrollSample(scrollTop: number): void {
  noteScrollSample(scrollTop, "home", "home");
}

export function noteScrollSample(
  scrollTop: number,
  feed = "home",
  pane = "home",
): void {
  if (!enabled()) return;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (!scrollSession) {
    scrollSession = {
      feed,
      pane,
      startedAt: now,
      lastAt: now,
      lastTop: scrollTop,
      lastPersistAt: now,
      direction: "none",
      peakVelocity: 0,
      distance: 0,
      directionChanges: 0,
    };
    const surfaceKey = `${feed}:${pane}`;
    if (!scrollStartedSurfaces.has(surfaceKey)) {
      scrollStartedSurfaces.add(surfaceKey);
      noteStability(
        "scroll_started",
        {
          feed,
          pane,
          scrollTop: Math.round(scrollTop),
          appliedMode: appliedIsolationMode,
          appliedControl: appliedIsolationMode,
        },
        true,
      );
    }
  } else {
    const dt = now - scrollSession.lastAt;
    if (dt >= SCROLL_SAMPLE_MIN_MS) {
      const delta = scrollTop - scrollSession.lastTop;
      const direction = delta > 1 ? "down" : delta < -1 ? "up" : scrollSession.direction;
      if (
        scrollSession.direction !== "none" &&
        direction !== "none" &&
        direction !== scrollSession.direction
      ) {
        scrollSession.directionChanges += 1;
      }
      const velocity = dt > 0 ? Math.abs(delta) / (dt / 1000) : 0;
      if (velocity > scrollSession.peakVelocity) scrollSession.peakVelocity = velocity;
      scrollSession.distance += Math.abs(delta);
      scrollSession.direction = direction;
      scrollSession.lastTop = scrollTop;
      scrollSession.lastAt = now;
    }
  }
  if (
    !reducedInstrumentation &&
    now - scrollSession.lastPersistAt >= SCROLL_PERSIST_MS
  ) {
    scrollSession.lastPersistAt = now;
    persistScrollSession("interval", false);
  }
  if (scrollIdleTimer != null) clearTimeout(scrollIdleTimer);
  scrollIdleTimer = setTimeout(() => {
    scrollIdleTimer = null;
    persistScrollSession("idle", !reducedInstrumentation);
    scrollSession = null;
    lastContinuation = false;
    lastPrune = false;
  }, SCROLL_IDLE_MS);
}

export function noteProfileSubtabChange(detail: {
  previousSubtab: string;
  nextSubtab: string;
  activeProfileHost: string;
}): void {
  if (!enabled()) return;
  const boot = readDocumentBootMarker();
  noteStability(
    "profile_subtab_change",
    {
      previousSubtab: detail.previousSubtab,
      nextSubtab: detail.nextSubtab,
      activeProfileHost: detail.activeProfileHost,
      appliedMode: getAppliedIsolationMode(),
      appliedControl: getAppliedIsolationMode(),
      documentGeneration: boot?.boot ?? 0,
      occurredAt: Date.now(),
    },
    true,
  );
}

export function noteProfileMediaSettled(detail: {
  subtab: string;
  presentedPosts: number;
  otherSubtabMounted: boolean;
  homeRetained: boolean;
}): void {
  if (!enabled()) return;
  const root =
    typeof document !== "undefined"
      ? document.querySelector('[data-tab="profile"]')
      : null;
  const media = sampleMountedMedia(root);
  const admission = sampleHomeSubsystemAdmission(root);
  const boot = readDocumentBootMarker();
  noteStability(
    "profile_media_settled",
    {
      subtab: detail.subtab,
      presentedPosts: detail.presentedPosts,
      sourcedPostImages: media.listSourcedImages,
      maxNaturalWidth: media.maxNaturalWidth,
      maxNaturalHeight: media.maxNaturalHeight,
      pagerCount: admission.postMediaPagers,
      videoCount: media.videos,
      playerCount: media.players,
      otherSubtabMounted: detail.otherSubtabMounted,
      homeRetained: detail.homeRetained,
      hiddenHostSourcedImages: media.hiddenHostSourcedImages,
      distantSourcedImages: media.distantSourcedImages,
      appliedMode: getAppliedIsolationMode(),
      documentGeneration: boot?.boot ?? 0,
      occurredAt: Date.now(),
    },
    true,
  );
}

export function noteHomeReturnResources(root: Element | null, mounted: number): void {
  noteFeedPopulationSnapshot(root, {
    feed: "home",
    mounted,
    settled: true,
    source: "home_return",
  });
}

export function readLastScrollSummary(): Record<string, string | number | boolean> | null {
  return lastScrollSummary;
}

export function startIosStabilityDiagnostics(): void {
  if (!enabled() || started || typeof window === "undefined") return;
  started = true;
  const boot = readDocumentBootMarker();
  noteStability(
    "document_boot",
    {
      boot: boot?.boot ?? 0,
      bootAt: boot?.at ?? 0,
      navigationType: boot?.navigationType ?? "unknown",
      platform: boot?.platform ?? "web",
    },
    true,
  );
  noteStability("react_app_mount", {}, true);
  void restoreIsolationMode();
  document.addEventListener("visibilitychange", () => {
    noteStability("document_visibility", {
      state: document.visibilityState,
      tab: getTabSlide()?.from ?? "",
    });
  });
  void import("@capacitor/app")
    .then(({ App }) => {
      void App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
          noteStability("app_foreground", {
            source: "native",
            tab: getTabSlide()?.from ?? "",
          });
        }
      });
    })
    .catch(() => {
      // Web diagnostics keep document_visibility only.
    });
  window.addEventListener("error", (event) => {
    noteStability(
      "js_error",
      {
        name: event.error instanceof Error ? event.error.name : "Error",
        message: sanitizeCrashText(String(event.message || "")).slice(0, 160),
      },
      true,
    );
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    noteStability(
      "js_rejection",
      {
        name: reason instanceof Error ? reason.name : "Rejection",
        message:
          reason instanceof Error
            ? sanitizeCrashText(reason.message).slice(0, 160)
            : sanitizeCrashText(String(reason ?? "")).slice(0, 160),
      },
      true,
    );
  });
  window.addEventListener("pagehide", () => {
    noteStability("document_pagehide", {}, true);
  });
}

export function noteReactAppUnmount(): void {
  noteStability("react_app_unmount", {}, true);
}

export async function readStabilitySnapshot(): Promise<StabilitySnapshot> {
  await flushStabilityEvents();
  return EchoStabilityDiagnostics.getSnapshot();
}

export async function clearStabilityHistory(): Promise<void> {
  queue = [];
  await EchoStabilityDiagnostics.clear();
}

function lastEventSummary(
  events: StabilityEvent[],
  kind: string,
  source?: string,
): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event || event.kind !== kind) continue;
    if (source && event.detail?.source !== source) continue;
    return JSON.stringify({
      t: event.t,
      persistedAt: event.persistedAt ?? event.t,
      detail: event.detail ?? {},
    });
  }
  return "none";
}

export function formatStabilityReport(input: {
  snapshot: StabilitySnapshot;
  version: string;
  build: string;
  checkpoint: string;
  device: string;
}): string {
  const boot = readDocumentBootMarker();
  const lines = [
    "EchoToo iOS Stability Diagnostic Report",
    `version: ${input.version}`,
    `nativeBuild: ${input.build}`,
    `checkpoint: ${input.checkpoint}`,
    `device: ${input.device}`,
    `nativeLaunchCount: ${input.snapshot.launchCount}`,
    `nativeLaunchId: ${input.snapshot.launchId || "unknown"}`,
    `documentBootCount: ${input.snapshot.documentBootCount}`,
    `documentBootAt: ${boot?.at ?? "unknown"}`,
    `sessionDocumentBoot: ${boot?.boot ?? "unknown"}`,
    `navigationType: ${boot?.navigationType ?? "unknown"}`,
    `webContentTerminationCount: ${input.snapshot.terminationCount}`,
    `memoryWarningCount: ${input.snapshot.memoryWarningCount}`,
    `lastTab: ${input.snapshot.lastTab || "unknown"}`,
    `lastFeed: ${input.snapshot.lastFeed || lastFeedSummary || "unknown"}`,
    `selectedMode: ${input.snapshot.selectedMode || "normal"}`,
    `appliedMode: ${input.snapshot.appliedMode || "normal"}`,
    `selectedControl: ${input.snapshot.selectedControl || input.snapshot.selectedMode || "normal"}`,
    `appliedControl: ${input.snapshot.appliedControl || input.snapshot.appliedMode || "normal"}`,
    `railsSuppressed: ${isHomeRailsOffIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `postObserversSuppressed: ${isHomePostObserversOffIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `topBarSuppressed: ${isHomeTopBarOffIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `attentionSuppressed: ${isHomeAttentionOffIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `minimalMediaPolicy: ${isMinimalMediaIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `hostInert: ${isHostInertIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `homeRouteInert: ${isHomeRouteInertIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `progressiveInert: ${isProgressiveInertIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `innerScroll: ${isHomeInnerScrollIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `inertCards: ${isInertCardsIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `flatPosts: ${isFlatPostsIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `noSwiper: ${isNoSwiperIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `noKeyDetailsScroller: ${isNoKeyDetailsScrollerIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `correctedFeedMedia: ${isCorrectedFeedMediaFamilyIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `keyDetailsSimplified: ${isKeyDetailsSimplifiedIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `stagedAppend: ${isStagedAppendIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `boundedMediaResidency: ${isBoundedMediaResidencyIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `fullMediaResidency: ${isFullMediaResidencyIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `staticMediaLoadStates: ${isStaticMediaLoadStatesIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `documentScrollHome: ${isDocumentScrollHomeIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `build78Reference: ${isBuild78ReferenceIsolationMode(input.snapshot.appliedMode || "normal")}`,
    `detachedPreloadPolicy: ${appliedDetachedPreloadPolicy(input.snapshot.appliedMode || "normal")}`,
    `mediaPlaceholderAnimationPolicy: ${appliedMediaPlaceholderAnimationPolicy(input.snapshot.appliedMode || "normal")}`,
    `homeScrollOwnerPolicy: ${appliedHomeScrollOwnerPolicy(input.snapshot.appliedMode || "normal")}`,
    `listCardDetachedPreloadStarts: ${readListCardDetachedPreloadStarts()}`,
    `originalSwiperFeed: ${(input.snapshot.appliedMode || "normal") === "original-swiper-feed"}`,
    `listMediaImplementation: ${appliedListMediaImplementation()}`,
    `manualPostMediaCarousels: true`,
    `imageCarouselAutoplay: false`,
    `mediaResidencyMode: ${appliedMediaResidencyMode(input.snapshot.appliedMode || "normal")}`,
    `wrapperTransformPolicy: ${
      listWrapperUsesRestingTransform(input.snapshot.appliedMode || "normal")
        ? "resting-translate"
        : "opacity-rest"
    }`,
    `admissionQueueDepth: ${readListMediaAdmissionStats().queueDepth}`,
    `activePreparations: ${readListMediaAdmissionStats().activePreparations}`,
    `admissionGranted: ${readListMediaAdmissionStats().granted}`,
    `admissionSettled: ${readListMediaAdmissionStats().settled}`,
    `admissionLoaded: ${readListMediaAdmissionStats().loaded}`,
    `admissionFailed: ${readListMediaAdmissionStats().failed}`,
    `admissionCanceled: ${readListMediaAdmissionStats().canceled}`,
    `admissionDropped: ${readListMediaAdmissionStats().dropped}`,
    `admissionDeduped: ${readListMediaAdmissionStats().deduped}`,
    `admissionMaxActive: ${readListMediaAdmissionStats().maxActive}`,
    `imageDeliveryPolicy: direct-object-v1`,
    `continuationStagedPresentationMode: ${appliedContinuationStagedPresentationMode(input.snapshot.appliedMode || "normal")}`,
    `osVersion: ${input.snapshot.osVersion || "unknown"}`,
    `deviceModel: ${input.snapshot.deviceModel || "unknown"}`,
    `activeSurface: ${input.snapshot.lastTab || "unknown"}/${input.snapshot.lastFeed || "unknown"}`,
    `terminationCountScope: native-session`,
    `controlOutcomesScope: per-mode-since-last-clear`,
    `modeActivatedAt: ${input.snapshot.modeActivatedAt || "unknown"}`,
    `currentTestStartedAt: ${input.snapshot.currentTestStartedAt || input.snapshot.modeActivatedAt || "unknown"}`,
    `reducedInstrumentation: ${input.snapshot.reducedInstrumentation === true}`,
    `controlOutcomes: ${JSON.stringify(input.snapshot.controlOutcomes ?? {})}`,
    `currentTestEvents: ${currentTestEventCount(input.snapshot)}`,
    `historicalTerminationCount: ${input.snapshot.terminationCount}`,
    `droppedEvents: ${input.snapshot.droppedEvents ?? 0}`,
    `lastForeground: ${lastEventSummary(input.snapshot.events, "app_foreground")}`,
    `lastDocumentVisibility: ${lastEventSummary(input.snapshot.events, "document_visibility")}`,
    `lastProfileSubtab: ${lastEventSummary(input.snapshot.events, "profile_subtab_change")}`,
    `lastProfileMedia: ${lastEventSummary(input.snapshot.events, "profile_media_settled")}`,
    `initialMedia: ${lastEventSummary(input.snapshot.events, "feed_state", "initial_commit")}`,
    `decodedMedia: ${lastEventSummary(input.snapshot.events, "feed_state", "decoded_ready")}`,
    `homeReturnMedia: ${lastEventSummary(input.snapshot.events, "feed_state", "home_return")}`,
    `lastScrollStarted: ${lastEventSummary(input.snapshot.events, "scroll_started")}`,
    `lastScroll: ${lastEventSummary(input.snapshot.events, "scroll_session")}`,
    `lastListMediaGesture: ${lastEventSummary(input.snapshot.events, "list_media_gesture")}`,
    `lastPostMediaPager: ${lastEventSummary(input.snapshot.events, "post_media_pager")}`,
    `lastGeometry: ${lastEventSummary(input.snapshot.events, "control_geometry")}`,
    `lastHomeSubsystem: ${lastEventSummary(input.snapshot.events, "home_subsystem")}`,
    "note: sampled scroll velocity is an estimate from scrollTop and time, not native compositor velocity.",
    "note: DOM image counts and decoded-pixel estimates are not WebContent process memory.",
    "note: eager/deferred counts use the loading attribute, not actual admission timing.",
    "note: post_media_pager.pagerCount is the interacted pager slide count, not the mounted pager total.",
    "note: home_subsystem init/mode_ready can sample before Posts mount; use settled population snapshots for pager counts.",
    "note: Key Details Simplified clips overflowing chips as a temporary experimental limitation.",
    "note: Minimal mode approximates card geometry from existing layout metadata and does not load images to measure them.",
    `activeTabGesture: ${getTabSlide()?.phase ?? "none"}`,
    "note: dx is finger displacement. Negative means the finger moved left.",
    "note: People to Home is a back swipe, so a completing gesture has positive dx.",
    `nativeAppPhysFootprintBytes: ${input.snapshot.nativeAppPhysFootprintBytes ?? "unavailable"}`,
    `nativeAvailableMemoryBytes: ${input.snapshot.nativeAvailableMemoryBytes ?? "unavailable"}`,
    "note: native memory figures are the app process, not WKWebView WebContent memory.",
    "note: a document boot does not by itself prove WebContent termination.",
    "note: event t is the occurrence time. persistedAt is when the native store wrote the event.",
    "note: webViewWebContentProcessDidTerminate does not report a public termination reason.",
    "note: structural controls A bare, B shell, C chrome, D minimal. Minimal Rails Off and Minimal Post Observers Off inherit Minimal media suppression. Normal remains the ordinary application baseline.",
    "currentTest:",
  ];
  const testStarted =
    input.snapshot.currentTestStartedAt || input.snapshot.modeActivatedAt || 0;
  for (const event of input.snapshot.events) {
    if (testStarted > 0 && event.t < testStarted) continue;
    appendReportEvent(lines, event);
  }
  lines.push("historicalEvents:");
  for (const event of input.snapshot.events) {
    appendReportEvent(lines, event);
  }
  return lines.join("\n");
}

function currentTestEventCount(snapshot: StabilitySnapshot): number {
  const testStarted = snapshot.currentTestStartedAt || snapshot.modeActivatedAt || 0;
  if (testStarted <= 0) return snapshot.events.length;
  return snapshot.events.filter((event) => event.t >= testStarted).length;
}

function appendReportEvent(lines: string[], event: StabilityEvent): void {
  const detail = event.detail ? ` ${JSON.stringify(event.detail)}` : "";
  const persisted =
    event.persistedAt != null && event.persistedAt !== event.t
      ? ` persistedAt=${event.persistedAt}`
      : "";
  lines.push(`${event.seq ?? "-"} ${event.t} ${event.kind}${persisted}${detail}`);
}

export function noteControlGeometry(
  detail: Record<string, string | number | boolean>,
): void {
  noteStability(
    "control_geometry",
    {
      ...detail,
      appliedControl: appliedIsolationMode,
      appliedMode: appliedIsolationMode,
    },
    true,
  );
}

export function __resetIosStabilityDiagnosticsForTests(): void {
  started = false;
  queue = [];
  lastFeedSummary = "";
  isolationReady = !IOS_STABILITY_DIAGNOSTICS_ENABLED;
  appliedIsolationMode = "normal";
  reducedInstrumentation = false;
  flushInFlight = false;
  flushAgain = false;
  isolationWaiters.length = 0;
  lastMountedPopulation = 0;
  lastContinuation = false;
  lastPrune = false;
  lastScrollSummary = null;
  scrollSession = null;
  if (scrollIdleTimer != null) {
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = null;
  }
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}
