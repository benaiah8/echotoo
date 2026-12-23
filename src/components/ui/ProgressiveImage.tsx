/**
 * ProgressiveImage — blur-up placeholder with optional natural (intrinsic) layout.
 *
 * Default layout (fill): absolute cover children + minHeight 200px (existing callers).
 * layout="natural": final image in document flow (width 100%, height auto, object-contain).
 * Pass 2E: session URL readiness skips blank/pulse when the same resolved URL already loaded.
 */

import React, { useState, useEffect, useRef } from "react";
import { getBestImageUrl } from "../../lib/imageOptimization";
import { imgUrlPublic } from "../../lib/img";
import { isLocalPreviewUrl } from "../../lib/localPreviewUrl";
import {
  getImageQuality,
  shouldSkipPrefetching,
  getConnectionType,
} from "../../lib/connectionAware";
import {
  getPublishedImageAspectRatio,
  rememberPublishedImageAspectRatio,
} from "../../lib/publishedMedia/publishedImageAspectRatioCache";
import {
  forgetProgressiveImageUrlReady,
  isProgressiveImageUrlReady,
  rememberProgressiveImageUrlReady,
} from "../../lib/progressiveImageReadinessCache";
import {
  getAppliedIsolationMode,
  isolationModeReady,
  onIsolationModeReady,
} from "../../lib/iosStabilityDiagnostics";
import { useHomeMinimalPresentation } from "../../lib/homeMinimalPresentation";
import {
  boundedMediaReleaseDistancePx,
  distanceOutsideViewportPx,
  ensureListScrollDirectionListener,
  listScrollDirection,
  mediaHostIsPresented,
  mediaIsAheadOfScroll,
  mediaReleaseViewports,
  mediaResidencyPolicy,
  mediaVerticalScrollRoot,
  retainedHostAllowsMediaRelease,
  shouldAdmitBoundedMedia,
  shouldAdmitProductionMedia,
  shouldReleaseBoundedMedia,
  shouldReleaseFullMedia,
  shouldReleaseProductionMedia,
} from "../../lib/boundedMediaResidency";
import {
  requestListMediaPreparation,
  settleListMediaPreparation,
} from "../../lib/listMediaAdmissionQueue";
import {
  mediaPlaceholderPulseClass,
  mediaReadinessOpacityClass,
} from "../../lib/staticMediaLoadStates";

export type ProgressiveImageLayout = "fill" | "natural";

interface ProgressiveImageProps {
  src: string;
  alt?: string;
  className?: string;
  viewportWidth?: number;
  rootMargin?: string;
  /** When true, load immediately without waiting for IntersectionObserver */
  priority?: boolean;
  /**
   * List-media residency. Ordinary list callers enable this unless
   * Build 78 Reference restores sticky sources.
   */
  boundedResidency?: boolean;
  /**
   * fill (default): absolute children + minHeight 200px.
   * natural: intrinsic ratio — final image in normal flow (published single-image).
   */
  layout?: ProgressiveImageLayout;
  /**
   * Object-fit for fill layout only (default cover — existing callers).
   * Multi published media uses contain inside the shared frame.
   */
  fit?: "cover" | "contain";
  /**
   * Fill-layout wrapper minHeight. Default "200px" (legacy).
   * Pass false when parent already supplies a fixed shared frame height.
   */
  fillMinHeight?: string | false;
  /** Fired with decoded bitmap size (natural layout / optional callers). */
  onNaturalSize?: (width: number, height: number) => void;
  onLoad?: () => void;
  onError?: () => void;
}

function getLowQualityUrl(
  url: string,
  connectionQuality?: "low" | "medium" | "high",
): string {
  if (!url) return "";

  if (isLocalPreviewUrl(url)) return url;

  if (!imgUrlPublic(url)) return "";

  const quality = connectionQuality || "low";
  const width = quality === "low" ? 50 : quality === "medium" ? 100 : 200;

  if (url.includes("cloudinary.com") || url.includes("res.cloudinary.com")) {
    const params =
      quality === "low" ? `q_auto:low&w_${width}` : `q_auto:eco&w_${width}`;
    if (url.includes("?")) {
      return `${url}&${params}`;
    }
    return `${url}?${params}`;
  }

  return url;
}

function reportNaturalSize(
  img: HTMLImageElement,
  src: string,
  onNaturalSize?: (width: number, height: number) => void,
): void {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!(w > 0) || !(h > 0)) return;
  rememberPublishedImageAspectRatio(src, w, h);
  onNaturalSize?.(w, h);
}

function resolveProgressiveUrls(
  src: string,
  viewportWidth: number,
): {
  publicUrl: string | null;
  optimizedUrl: string;
  lowQualityUrl: string;
} {
  const publicUrl = imgUrlPublic(src);
  if (!publicUrl) {
    return { publicUrl: null, optimizedUrl: "", lowQualityUrl: "" };
  }
  const connectionQuality = getImageQuality();
  const adjustedViewportWidth =
    connectionQuality === "low"
      ? Math.min(viewportWidth, 300)
      : connectionQuality === "medium"
        ? Math.min(viewportWidth, 600)
        : viewportWidth;
  const optimizedUrl = getBestImageUrl(publicUrl, adjustedViewportWidth);
  const lowQualityUrl = getLowQualityUrl(optimizedUrl, connectionQuality);
  return { publicUrl, optimizedUrl, lowQualityUrl };
}

/** LI1D.1 — plain <img> for blob:/capacitor:/file:/Capacitor localhost previews. */
function LocalSessionPreviewImage({
  src,
  alt = "",
  className = "",
  layout = "fill",
  fit = "cover",
  fillMinHeight = "200px",
  onNaturalSize,
  onLoad,
  onError,
}: ProgressiveImageProps) {
  if (layout === "natural") {
    const knownRatio = getPublishedImageAspectRatio(src);
    return (
      <div
        className={`relative w-full overflow-hidden ${className}`}
        data-progressive-layout="natural"
        style={
          knownRatio != null
            ? { aspectRatio: `${knownRatio}` }
            : { width: "100%" }
        }
      >
        <img
          src={src}
          alt={alt}
          className="block h-auto w-full object-contain"
          draggable={false}
          onLoad={(e) => {
            reportNaturalSize(e.currentTarget, src, onNaturalSize);
            onLoad?.();
          }}
          onError={onError}
        />
      </div>
    );
  }

  const fitClass = fit === "contain" ? "object-contain" : "object-cover";
  return (
    <div
      className={`relative h-full w-full overflow-hidden ${className}`}
      style={
        fillMinHeight === false ? undefined : { minHeight: fillMinHeight }
      }
    >
      <img
        src={src}
        alt={alt}
        className={`absolute inset-0 h-full w-full ${fitClass}`}
        draggable={false}
        onLoad={(e) => {
          reportNaturalSize(e.currentTarget, src, onNaturalSize);
          onLoad?.();
        }}
        onError={onError}
      />
    </div>
  );
}

function ProgressiveRemoteImage({
  src,
  alt = "",
  className = "",
  viewportWidth = 400,
  rootMargin = "200px",
  priority = false,
  boundedResidency = false,
  layout = "fill",
  fit = "cover",
  fillMinHeight = "200px",
  onNaturalSize,
  onLoad,
  onError,
}: ProgressiveImageProps) {
  const natural = layout === "natural";
  const [observedNaturalRatio, setObservedNaturalRatio] = useState<number | null>(
    () => (layout === "natural" ? getPublishedImageAspectRatio(src) : null),
  );
  const knownNaturalRatio = natural
    ? (observedNaturalRatio ?? getPublishedImageAspectRatio(src))
    : null;
  const fitClass = fit === "contain" ? "object-contain" : "object-cover";

  const { publicUrl, optimizedUrl, lowQualityUrl } = resolveProgressiveUrls(
    src,
    viewportWidth,
  );
  const sameSourceProgression =
    Boolean(optimizedUrl) && lowQualityUrl === optimizedUrl;

  const highReadyInitial = isProgressiveImageUrlReady(optimizedUrl);
  const lowReadyInitial =
    highReadyInitial || isProgressiveImageUrlReady(lowQualityUrl);

  const [lowQualityLoaded, setLowQualityLoaded] = useState(lowReadyInitial);
  const [highQualityLoaded, setHighQualityLoaded] = useState(highReadyInitial);
  const homeMinimal = useHomeMinimalPresentation();
  const suppressHomeMedia = homeMinimal.suppress;
  const appliedMode = getAppliedIsolationMode();
  const residencyPolicy = mediaResidencyPolicy(appliedMode);
  const pulseClass = mediaPlaceholderPulseClass(appliedMode);
  const [modeReady, setModeReady] = useState(isolationModeReady);
  const [shouldLoad, setShouldLoad] = useState(
    () =>
      isolationModeReady() &&
      !suppressHomeMedia &&
      !boundedResidency &&
      (!!priority || lowReadyInitial || highReadyInitial),
  );
  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const admissionGenerationRef = useRef(0);
  const admissionCleanupRef = useRef<(() => void) | null>(null);
  const onLoadRef = useRef(onLoad);
  const onErrorRef = useRef(onError);
  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  const admissionKey = optimizedUrl || src;

  const hostReleasesWhenHidden =
    residencyPolicy === "full" || residencyPolicy === "production";

  const readContainerRect = () => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return null;
    return el.getBoundingClientRect();
  };

  const readContainerDistancePx = () => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return Number.POSITIVE_INFINITY;
    if (hostReleasesWhenHidden && !mediaHostIsPresented(el)) {
      return Number.POSITIVE_INFINITY;
    }
    const shell = el.closest(".feed-item");
    const rect = (shell ?? el).getBoundingClientRect();
    return distanceOutsideViewportPx({
      top: rect.top,
      bottom: rect.bottom,
      viewportHeight: window.innerHeight,
    });
  };

  const shouldAdmitCurrentMedia = (distancePx: number) => {
    const viewportHeight =
      typeof window !== "undefined" ? window.innerHeight : 0;
    if (residencyPolicy === "production") {
      const rect = readContainerRect();
      const ahead = rect
        ? mediaIsAheadOfScroll({
            top: rect.top,
            bottom: rect.bottom,
            viewportHeight,
            direction: listScrollDirection(),
          })
        : false;
      return shouldAdmitProductionMedia({
        distancePx,
        viewportHeight,
        ahead,
      });
    }
    return shouldAdmitBoundedMedia({
      distancePx,
      viewportHeight,
      rootMarginPx: 200,
    });
  };

  const restoreReadyFlags = () => {
    const highReady = isProgressiveImageUrlReady(optimizedUrl);
    const lowReady = highReady || isProgressiveImageUrlReady(lowQualityUrl);
    setHighQualityLoaded(highReady);
    setLowQualityLoaded(lowReady);
  };

  const rememberObservedNaturalRatio = (img: HTMLImageElement) => {
    reportNaturalSize(img, src, onNaturalSize);
    if (!natural) return;
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (width > 0 && height > 0) {
      setObservedNaturalRatio(width / height);
    }
  };

  const admitSources = () => {
    restoreReadyFlags();
    setShouldLoad(true);
  };

  const requestAdmission = (distancePx: number) => {
    if (shouldLoad) return;
    if (residencyPolicy !== "production") {
      admitSources();
      return;
    }
    ensureListScrollDirectionListener();
    const generation = admissionGenerationRef.current;
    const visible = distancePx <= 0;
    admissionCleanupRef.current?.();
    admissionCleanupRef.current = requestListMediaPreparation({
      key: admissionKey,
      distancePx,
      visible: visible || Boolean(priority),
      generation,
      stillEligible: () => {
        if (generation !== admissionGenerationRef.current) return false;
        const el = containerRef.current;
        if (!el) return false;
        if (hostReleasesWhenHidden && !mediaHostIsPresented(el)) return false;
        return shouldAdmitCurrentMedia(readContainerDistancePx());
      },
      onGrant: () => {
        if (generation !== admissionGenerationRef.current) {
          settleListMediaPreparation(admissionKey, "released", generation);
          return;
        }
        admitSources();
        if (
          isProgressiveImageUrlReady(optimizedUrl) ||
          isProgressiveImageUrlReady(lowQualityUrl)
        ) {
          settleListMediaPreparation(admissionKey, "loaded", generation);
        }
      },
    });
  };

  const releaseSources = () => {
    admissionGenerationRef.current += 1;
    admissionCleanupRef.current?.();
    admissionCleanupRef.current = null;
    settleListMediaPreparation(admissionKey, "released");
    setShouldLoad(false);
    setHighQualityLoaded(false);
    setLowQualityLoaded(false);
  };

  // URL / variant change: adopt readiness for the new resolved URLs (never keep stale paint).
  useEffect(() => {
    setObservedNaturalRatio(
      natural ? getPublishedImageAspectRatio(src) : null,
    );
    const highReady = isProgressiveImageUrlReady(optimizedUrl);
    const lowReady = highReady || isProgressiveImageUrlReady(lowQualityUrl);
    setHighQualityLoaded(highReady);
    setLowQualityLoaded(lowReady);
    if (suppressHomeMedia) {
      setShouldLoad(false);
      setHighQualityLoaded(false);
      setLowQualityLoaded(false);
      return;
    }
    if (!modeReady) return;
    if (boundedResidency) {
      const distancePx = readContainerDistancePx();
      if (
        shouldAdmitCurrentMedia(distancePx) &&
        (priority || lowReady || highReady)
      ) {
        requestAdmission(distancePx);
      }
      return;
    }
    if (priority || lowReady || highReady) {
      setShouldLoad(true);
    }
  }, [
    src,
    natural,
    optimizedUrl,
    lowQualityUrl,
    priority,
    modeReady,
    suppressHomeMedia,
    boundedResidency,
  ]);

  useEffect(() => onIsolationModeReady(() => setModeReady(true)), []);

  useEffect(() => {
    if (suppressHomeMedia) return;
    if (!(modeReady && priority && !shouldLoad)) return;
    if (!boundedResidency) {
      setShouldLoad(true);
      return;
    }
    const distancePx = readContainerDistancePx();
    if (shouldAdmitCurrentMedia(distancePx)) {
      requestAdmission(distancePx);
    }
  }, [priority, shouldLoad, modeReady, suppressHomeMedia, boundedResidency]);

  useEffect(() => {
    if (suppressHomeMedia || !modeReady || !containerRef.current) return;
    if (!boundedResidency && shouldLoad) return;

    const viewportHeight =
      typeof window !== "undefined" ? window.innerHeight : 0;
    // Observe the Post shell when present. Offscreen content-visibility can
    // skip descendant rendering, which otherwise leaves IntersectionObserver
    // silent and distant sources admitted.
    const observeTarget =
      containerRef.current.closest(".feed-item") ?? containerRef.current;
    const applyResidency = (rect: DOMRectReadOnly, intersecting: boolean) => {
      if (!boundedResidency) {
        if (intersecting) {
          setShouldLoad(true);
        }
        return;
      }
      const distancePx =
        hostReleasesWhenHidden &&
        !mediaHostIsPresented(containerRef.current)
          ? Number.POSITIVE_INFINITY
          : distanceOutsideViewportPx({
              top: rect.top,
              bottom: rect.bottom,
              viewportHeight:
                typeof window !== "undefined"
                  ? window.innerHeight
                  : viewportHeight,
            });
      if (shouldAdmitCurrentMedia(distancePx)) {
        requestAdmission(distancePx);
        return;
      }
      const online =
        typeof navigator === "undefined" ? true : navigator.onLine !== false;
      const release =
        residencyPolicy === "production"
          ? shouldReleaseProductionMedia({
              distancePx,
              viewportHeight:
                typeof window !== "undefined"
                  ? window.innerHeight
                  : viewportHeight,
              online,
              hostPresented: mediaHostIsPresented(containerRef.current),
              currentlyAdmitted: shouldLoad,
            })
          : residencyPolicy === "full"
            ? shouldReleaseFullMedia({
                distancePx,
                viewportHeight:
                  typeof window !== "undefined"
                    ? window.innerHeight
                    : viewportHeight,
                online,
                hostPresented: mediaHostIsPresented(containerRef.current),
                currentlyAdmitted: shouldLoad,
              })
            : shouldReleaseBoundedMedia({
                distancePx,
                viewportHeight:
                  typeof window !== "undefined"
                    ? window.innerHeight
                    : viewportHeight,
                online,
                hostVisible: retainedHostAllowsMediaRelease(
                  containerRef.current,
                ),
                currentlyAdmitted: shouldLoad,
              });
      if (release) {
        releaseSources();
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        applyResidency(entry.boundingClientRect, entry.isIntersecting);
        if (!boundedResidency && entry.isIntersecting) {
          observer.disconnect();
        }
      },
      {
        root: boundedResidency
          ? mediaVerticalScrollRoot(containerRef.current)
          : null,
        rootMargin: boundedResidency
          ? `${boundedMediaReleaseDistancePx(
              viewportHeight,
              mediaReleaseViewports(residencyPolicy),
            )}px 0px`
          : rootMargin,
        threshold: boundedResidency ? [0, 0.01, 0.25, 0.5, 1] : 0.01,
      },
    );

    const scrollRoot = boundedResidency
      ? mediaVerticalScrollRoot(containerRef.current)
      : null;
    const onScroll = () => {
      applyResidency(observeTarget.getBoundingClientRect(), false);
    };
    observer.observe(observeTarget);
    if (scrollRoot) {
      scrollRoot.addEventListener("scroll", onScroll, { passive: true });
    }
    applyResidency(observeTarget.getBoundingClientRect(), false);
    return () => {
      observer.disconnect();
      if (scrollRoot) {
        scrollRoot.removeEventListener("scroll", onScroll);
      }
    };
  }, [
    rootMargin,
    shouldLoad,
    modeReady,
    suppressHomeMedia,
    boundedResidency,
    residencyPolicy,
  ]);

  useEffect(() => {
    if (!boundedResidency || !hostReleasesWhenHidden || !shouldLoad) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    if (!mediaHostIsPresented(containerRef.current)) {
      releaseSources();
    }
  });

  useEffect(() => {
    return () => {
      admissionCleanupRef.current?.();
      admissionCleanupRef.current = null;
      settleListMediaPreparation(admissionKey, "released");
    };
  }, [admissionKey]);

  useEffect(() => {
    if (sameSourceProgression) return;
    if (suppressHomeMedia || !shouldLoad || lowQualityLoaded) return;
    if (!lowQualityUrl) return;

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      rememberProgressiveImageUrlReady(lowQualityUrl);
      requestAnimationFrame(() => {
        if (cancelled) return;
        setLowQualityLoaded(true);
      });
    };
    img.onerror = () => {
      if (cancelled) return;
      // Do not cache failures — advance past LQ stage only for this mount.
      setLowQualityLoaded(true);
      setHighQualityLoaded(true);
    };
    img.src = lowQualityUrl;
    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
    };
  }, [
    shouldLoad,
    lowQualityUrl,
    lowQualityLoaded,
    suppressHomeMedia,
    sameSourceProgression,
  ]);

  useEffect(() => {
    if (suppressHomeMedia || highQualityLoaded) return;
    if (!optimizedUrl) return;
    if (sameSourceProgression) {
      if (!shouldLoad) return;
    } else if (!lowQualityLoaded) {
      return;
    }

    if (
      !sameSourceProgression &&
      (shouldSkipPrefetching() ||
        getConnectionType() === "2g" ||
        getConnectionType() === "slow-2g")
    ) {
      // Stay on LQ for this mount — do not mark HQ URL ready.
      setHighQualityLoaded(true);
      onLoadRef.current?.();
      return;
    }

    // Same-source presentation uses the displayed <img> as the only prepare.
    if (sameSourceProgression) return;

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      rememberProgressiveImageUrlReady(optimizedUrl);
      requestAnimationFrame(() => {
        if (cancelled) return;
        setHighQualityLoaded(true);
        onLoadRef.current?.();
      });
    };
    img.onerror = () => {
      if (cancelled) return;
      forgetProgressiveImageUrlReady(optimizedUrl);
      setHighQualityLoaded(true);
      onErrorRef.current?.();
    };
    img.src = optimizedUrl;
    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
    };
  }, [
    shouldLoad,
    lowQualityLoaded,
    optimizedUrl,
    highQualityLoaded,
    suppressHomeMedia,
    sameSourceProgression,
  ]);

  if (!publicUrl) {
    return (
      <div
        className={`relative overflow-hidden ${className}`}
        style={
          natural
            ? knownNaturalRatio != null
              ? { width: "100%", aspectRatio: `${knownNaturalRatio}` }
              : { width: "100%" }
            : fillMinHeight === false
              ? undefined
              : { minHeight: fillMinHeight }
        }
      >
        <div
          className={
            natural
              ? `w-full bg-[var(--surface-2)] ${pulseClass}`.trim()
              : `absolute inset-0 bg-[var(--surface-2)] ${pulseClass}`.trim()
          }
          style={
            natural && knownNaturalRatio != null
              ? { aspectRatio: `${knownNaturalRatio}` }
              : natural
                ? { aspectRatio: "1 / 1" }
                : undefined
          }
        />
      </div>
    );
  }

  const handleDisplayedHighError = () => {
    settleListMediaPreparation(
      admissionKey,
      "failed",
      admissionGenerationRef.current,
    );
    forgetProgressiveImageUrlReady(optimizedUrl);
    setHighQualityLoaded(false);
    setLowQualityLoaded(isProgressiveImageUrlReady(lowQualityUrl));
    onErrorRef.current?.();
  };

  const settleDisplayedLoad = () => {
    settleListMediaPreparation(
      admissionKey,
      "loaded",
      admissionGenerationRef.current,
    );
  };

  if (suppressHomeMedia) {
    return (
      <div
        ref={containerRef}
        className={`relative overflow-hidden bg-[var(--surface-2)] ${className}`}
        data-progressive-layout={natural ? "natural" : "fill"}
        data-home-minimal-media="true"
        data-home-minimal-geometry={knownNaturalRatio != null ? "known-ratio" : "approx"}
        style={
          natural
            ? knownNaturalRatio != null
              ? { width: "100%", aspectRatio: `${knownNaturalRatio}` }
              : { width: "100%", aspectRatio: "1 / 1" }
            : fillMinHeight === false
              ? { width: "100%", height: "100%" }
              : { minHeight: fillMinHeight }
        }
      />
    );
  }

  if (natural) {
    const flowSrc = sameSourceProgression
      ? shouldLoad
        ? optimizedUrl
        : ""
      : highQualityLoaded
        ? optimizedUrl
        : lowQualityLoaded
          ? lowQualityUrl
          : "";
    return (
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden ${className}`}
        data-progressive-layout="natural"
        data-progressive-same-source={sameSourceProgression ? "true" : "false"}
        data-progressive-ready={
          highQualityLoaded ? "high" : lowQualityLoaded ? "low" : "none"
        }
        style={
          knownNaturalRatio != null
            ? { width: "100%", aspectRatio: `${knownNaturalRatio}` }
            : { width: "100%" }
        }
      >
        {sameSourceProgression && !highQualityLoaded ? (
          <div
            className={`w-full bg-[var(--surface-2)] ${pulseClass}`.trim()}
            style={
              knownNaturalRatio != null
                ? { aspectRatio: `${knownNaturalRatio}` }
                : { aspectRatio: "1 / 1" }
            }
            aria-hidden
            data-progressive-placeholder={
              knownNaturalRatio != null ? "known-ratio" : "square"
            }
          />
        ) : null}
        {!flowSrc && !sameSourceProgression ? (
          <div
            className={`w-full bg-[var(--surface-2)] ${pulseClass}`.trim()}
            style={
              knownNaturalRatio != null
                ? { aspectRatio: `${knownNaturalRatio}` }
                : { aspectRatio: "1 / 1" }
            }
            aria-hidden
            data-progressive-placeholder={
              knownNaturalRatio != null ? "known-ratio" : "square"
            }
          />
        ) : flowSrc ? (
          <img
            ref={imgRef}
            src={flowSrc}
            alt={alt}
            className={
              sameSourceProgression && !highQualityLoaded
                ? "absolute inset-0 h-full w-full object-contain opacity-0"
                : "block h-auto w-full object-contain"
            }
            draggable={false}
            onLoad={(e) => {
              if (flowSrc === optimizedUrl) {
                rememberProgressiveImageUrlReady(optimizedUrl);
              } else if (flowSrc === lowQualityUrl) {
                rememberProgressiveImageUrlReady(lowQualityUrl);
              }
              rememberObservedNaturalRatio(e.currentTarget);
              settleDisplayedLoad();
              if (sameSourceProgression) {
                setLowQualityLoaded(true);
                setHighQualityLoaded(true);
                onLoadRef.current?.();
              } else if (highQualityLoaded) {
                onLoadRef.current?.();
              }
            }}
            onError={
              flowSrc === optimizedUrl ? handleDisplayedHighError : onError
            }
          />
        ) : null}
        {!sameSourceProgression && lowQualityLoaded && !highQualityLoaded ? (
          <img
            src={lowQualityUrl}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-100 blur-sm"
            style={{ transform: "scale(1.02)" }}
            aria-hidden
          />
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden ${className}`}
      style={
        fillMinHeight === false ? undefined : { minHeight: fillMinHeight }
      }
      data-progressive-layout="fill"
      data-progressive-fit={fit}
      data-progressive-same-source={sameSourceProgression ? "true" : "false"}
      data-progressive-ready={
        highQualityLoaded ? "high" : lowQualityLoaded ? "low" : "none"
      }
    >
      {sameSourceProgression ? (
        <>
          {shouldLoad ? (
            <img
              ref={imgRef}
              src={optimizedUrl}
              alt={alt}
              className={`absolute inset-0 h-full w-full ${fitClass} ${mediaReadinessOpacityClass(
                highQualityLoaded,
                appliedMode,
              )}`}
              onLoad={(e) => {
                rememberProgressiveImageUrlReady(optimizedUrl);
                rememberObservedNaturalRatio(e.currentTarget);
                settleDisplayedLoad();
                setLowQualityLoaded(true);
                setHighQualityLoaded(true);
                onLoadRef.current?.();
              }}
              onError={handleDisplayedHighError}
            />
          ) : null}
          {!highQualityLoaded ? (
            <div
              className={`absolute inset-0 bg-[var(--surface-2)] ${pulseClass}`.trim()}
            />
          ) : null}
        </>
      ) : (
        <>
          {lowQualityLoaded && !highQualityLoaded && (
            <img
              ref={imgRef}
              src={lowQualityUrl}
              alt={alt}
              className={`absolute inset-0 h-full w-full ${fitClass} opacity-100 blur-sm ${
                pulseClass ? "transition-opacity duration-300" : ""
              }`.trim()}
              style={{
                filter: "blur(10px)",
                transform: "scale(1.1)",
              }}
              onLoad={() => {
                rememberProgressiveImageUrlReady(lowQualityUrl);
              }}
            />
          )}

          {highQualityLoaded && (
            <img
              src={optimizedUrl}
              alt={alt}
              className={`absolute inset-0 h-full w-full ${fitClass} opacity-100 ${
                pulseClass ? "transition-opacity duration-300" : ""
              }`.trim()}
              onLoad={(e) => {
                rememberProgressiveImageUrlReady(optimizedUrl);
                rememberObservedNaturalRatio(e.currentTarget);
                settleDisplayedLoad();
                onLoadRef.current?.();
              }}
              onError={handleDisplayedHighError}
            />
          )}

          {!lowQualityLoaded && (
            <div
              className={`absolute inset-0 bg-[var(--surface-2)] ${pulseClass}`.trim()}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * Progressive remote images, or direct local session preview (LI1D.1).
 * Hook-safe: branches to separate components so hook counts stay stable.
 */
export default function ProgressiveImage(props: ProgressiveImageProps) {
  if (isLocalPreviewUrl(props.src)) {
    return <LocalSessionPreviewImage {...props} />;
  }
  return <ProgressiveRemoteImage {...props} />;
}
