/**
 * M5.6A–C — Full-screen private messaging image viewer (DM + group).
 * Swiper Zoom; secure sign refresh; Save/Download via fresh authorization.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { Swiper, SwiperSlide } from "swiper/react";
import { Zoom } from "swiper/modules";
import type { Swiper as SwiperType } from "swiper";
import "swiper/swiper.css";
import "swiper/css/zoom";
import {
  applyLightboxSwipeContentStyle,
  clearLightboxSwipeContentStyle,
  lightboxSwipeBackdropRgba,
  LIGHTBOX_SWIPE_VERTICAL_THRESHOLD,
} from "../../lib/lightboxSwipeDim";
import { acquirePullToRefreshBlock } from "../../lib/pullToRefreshBlock";
import { useOverlayBackgroundScrollLock } from "../../hooks/useOverlayBackgroundScrollLock";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import {
  exportPrivateDmImage,
  isAuthorizedExportUrl,
} from "../../lib/dmImage/exportPrivateDmImage";
import {
  isPrivateViewerDisplayUrl,
  resolvePrivateImageViewerUrl,
  type PrivateImageViewerMessage,
} from "../../lib/dmImage/resolvePrivateImageViewerUrl";

export const DM_PRIVATE_IMAGE_LIGHTBOX_Z = 10050;
const HISTORY_MARKER = "dmPrivateImageLightbox";
const ZOOM_OPTS = { maxRatio: 3, minRatio: 1, toggle: true } as const;
const ZOOMED_EPS = 1.01;

export type DmPrivateImageLightboxProps = {
  open: boolean;
  viewerUserId: string | null;
  message: PrivateImageViewerMessage | null;
  /** Bubble hint (may be stale https or sender blob). */
  hintSrc: string | null;
  onClose: () => void;
};

type ViewerPhase =
  | { kind: "loading" }
  | { kind: "ready"; src: string; canExport: boolean }
  | { kind: "expired" }
  | { kind: "unavailable" };

function readyPhase(
  src: string,
  source: "cache" | "signed" | "blob"
): ViewerPhase {
  const canExport =
    source !== "blob" && isAuthorizedExportUrl(src);
  return { kind: "ready", src, canExport };
}

export default function DmPrivateImageLightbox({
  open,
  viewerUserId,
  message,
  hintSrc,
  onClose,
}: DmPrivateImageLightboxProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const swipeContentRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const zoomScaleRef = useRef(1);
  const swiperRef = useRef<SwiperType | null>(null);
  const historyPushedRef = useRef(false);
  const skipPopstateRef = useRef(false);
  const resolveGenRef = useRef(0);
  const loadRetryUsedRef = useRef(false);
  const exportBusyRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;

  const [phase, setPhase] = useState<ViewerPhase>({ kind: "loading" });
  const [exporting, setExporting] = useState(false);

  const finishClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    onCloseRef.current();
    window.setTimeout(() => {
      closingRef.current = false;
    }, 160);
  }, []);

  useOverlayBackgroundScrollLock(open);

  useEffect(() => {
    if (!open) return;
    return acquirePullToRefreshBlock();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finishClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, finishClose]);

  useEffect(() => {
    if (!open) return;
    if (typeof window === "undefined") return;
    if (!historyPushedRef.current) {
      window.history.pushState(
        { [HISTORY_MARKER]: true },
        "",
        window.location.href
      );
      historyPushedRef.current = true;
    }
    const onPopState = () => {
      if (skipPopstateRef.current) {
        skipPopstateRef.current = false;
        return;
      }
      finishClose();
    };
    window.addEventListener("popstate", onPopState);
    const unsubAndroid = subscribeAndroidHardwareBack(() => {
      finishClose();
    });
    return () => {
      window.removeEventListener("popstate", onPopState);
      unsubAndroid();
    };
  }, [open, finishClose]);

  useEffect(() => {
    if (open) return;
    if (!historyPushedRef.current) return;
    if (typeof window === "undefined") return;
    const st = window.history.state as Record<string, boolean> | null;
    if (!(st && st[HISTORY_MARKER] === true)) {
      historyPushedRef.current = false;
      return;
    }
    skipPopstateRef.current = true;
    const t = window.setTimeout(() => {
      const cur = window.history.state as Record<string, boolean> | null;
      if (cur && cur[HISTORY_MARKER] === true) {
        window.history.back();
      }
      historyPushedRef.current = false;
    }, 100);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setExporting(false);
      exportBusyRef.current = false;
    }
  }, [open]);

  // M5.6B: authorize on open (reuse fresh cache / blob; else sign).
  useEffect(() => {
    if (!open || !message) {
      setPhase({ kind: "loading" });
      return;
    }
    closingRef.current = false;
    zoomScaleRef.current = 1;
    loadRetryUsedRef.current = false;
    setPhase({ kind: "loading" });
    const gen = ++resolveGenRef.current;
    let cancelled = false;

    void resolvePrivateImageViewerUrl({
      viewerUserId,
      message,
      hintSrc,
      forceRefresh: false,
    }).then((result) => {
      if (cancelled || gen !== resolveGenRef.current) return;
      if (result.status === "ready") {
        setPhase(readyPhase(result.src, result.source));
        return;
      }
      if (result.status === "expired") {
        setPhase({ kind: "expired" });
        return;
      }
      setPhase({ kind: "unavailable" });
    });

    return () => {
      cancelled = true;
    };
  }, [open, message, viewerUserId, hintSrc]);

  const recoverFromLoadFailure = useCallback(() => {
    if (!open || !message) return;
    if (loadRetryUsedRef.current) {
      setPhase({ kind: "unavailable" });
      return;
    }
    const hint = (hintSrc ?? "").trim();
    if (hint.startsWith("blob:") || hint.startsWith("data:image/")) {
      loadRetryUsedRef.current = true;
      setPhase({ kind: "unavailable" });
      return;
    }
    loadRetryUsedRef.current = true;
    setPhase({ kind: "loading" });
    const gen = ++resolveGenRef.current;
    void resolvePrivateImageViewerUrl({
      viewerUserId,
      message,
      hintSrc: null,
      forceRefresh: true,
    }).then((result) => {
      if (gen !== resolveGenRef.current) return;
      if (result.status === "ready") {
        setPhase(readyPhase(result.src, result.source));
        return;
      }
      if (result.status === "expired") {
        setPhase({ kind: "expired" });
        return;
      }
      setPhase({ kind: "unavailable" });
    });
  }, [open, message, viewerUserId, hintSrc]);

  const handleSave = useCallback(async () => {
    if (!open || !message) return;
    if (exportBusyRef.current || exporting) return;
    if (phase.kind !== "ready" || !phase.canExport) return;

    exportBusyRef.current = true;
    setExporting(true);
    const gen = resolveGenRef.current;
    try {
      const result = await exportPrivateDmImage({
        viewerUserId,
        message,
        isCurrent: () =>
          openRef.current && gen === resolveGenRef.current,
      });
      if (!openRef.current || gen !== resolveGenRef.current) return;
      if (!result.ok) {
        if (result.code === "closed") return;
        if (result.code === "expired") {
          setPhase({ kind: "expired" });
        }
        toast.error(result.message);
        return;
      }
      if (result.outcome === "cancelled") return;
      if (result.outcome === "native_share") {
        toast.success("Share opened — choose Save Image or Photos", {
          duration: 2200,
        });
        return;
      }
      toast.success("Download started", { duration: 1600 });
    } finally {
      exportBusyRef.current = false;
      if (openRef.current) setExporting(false);
    }
  }, [open, message, viewerUserId, phase, exporting]);

  useLayoutEffect(() => {
    if (!open) return;
    const overlayEl = overlayRef.current;
    if (!overlayEl) return;

    let swipeStartY = 0;
    let swipeStartX = 0;
    let isVerticalSwipe = false;

    const handleSwipeStart = (e: TouchEvent) => {
      if (zoomScaleRef.current > ZOOMED_EPS) return;
      if (e.touches.length !== 1) return;
      swipeStartY = e.touches[0].clientY;
      swipeStartX = e.touches[0].clientX;
      isVerticalSwipe = false;
    };

    const handleSwipeMove = (e: TouchEvent) => {
      if (!swipeStartY) return;
      if (zoomScaleRef.current > ZOOMED_EPS) {
        swipeStartY = 0;
        isVerticalSwipe = false;
        overlayEl.style.backgroundColor = "";
        clearLightboxSwipeContentStyle(swipeContentRef.current);
        return;
      }
      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;
      const diffY = currentY - swipeStartY;
      const diffX = Math.abs(currentX - swipeStartX);
      if (diffY > LIGHTBOX_SWIPE_VERTICAL_THRESHOLD && diffY > diffX) {
        isVerticalSwipe = true;
        overlayEl.style.backgroundColor = lightboxSwipeBackdropRgba(diffY);
        applyLightboxSwipeContentStyle(swipeContentRef.current, diffY);
      }
    };

    const handleSwipeEnd = (e: TouchEvent) => {
      if (!swipeStartY) return;
      const endY = e.changedTouches[0].clientY;
      const diffY = endY - swipeStartY;
      if (
        isVerticalSwipe &&
        diffY > 100 &&
        zoomScaleRef.current <= ZOOMED_EPS
      ) {
        finishClose();
      } else {
        overlayEl.style.backgroundColor = "";
        clearLightboxSwipeContentStyle(swipeContentRef.current);
      }
      swipeStartY = 0;
      swipeStartX = 0;
      isVerticalSwipe = false;
    };

    overlayEl.addEventListener("touchstart", handleSwipeStart, {
      passive: true,
    });
    overlayEl.addEventListener("touchmove", handleSwipeMove, { passive: true });
    overlayEl.addEventListener("touchend", handleSwipeEnd, { passive: true });

    return () => {
      overlayEl.removeEventListener("touchstart", handleSwipeStart);
      overlayEl.removeEventListener("touchmove", handleSwipeMove);
      overlayEl.removeEventListener("touchend", handleSwipeEnd);
      overlayEl.style.backgroundColor = "";
      clearLightboxSwipeContentStyle(swipeContentRef.current);
    };
  }, [open, finishClose, phase]);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (closingRef.current) return;
      const t = e.target as HTMLElement;
      if (
        t.closest(".swiper-zoom-container") ||
        t.closest("[data-dm-private-lightbox-close]") ||
        t.closest("[data-dm-private-lightbox-save]")
      ) {
        return;
      }
      finishClose();
    },
    [finishClose]
  );

  if (!open || typeof document === "undefined") return null;

  const readySrc =
    phase.kind === "ready" && isPrivateViewerDisplayUrl(phase.src)
      ? phase.src.trim()
      : null;

  const showSave = phase.kind === "ready" && phase.canExport;
  const saveDisabled = !showSave || exporting;

  const statusLabel =
    phase.kind === "expired"
      ? "Photo expired"
      : phase.kind === "unavailable"
        ? "Photo unavailable"
        : phase.kind === "loading"
          ? "Loading photo…"
          : null;

  return createPortal(
    <div
      ref={overlayRef}
      data-dm-private-image-lightbox=""
      data-dm-private-lightbox-phase={phase.kind}
      className="fixed inset-0 flex flex-col bg-black/92"
      style={{
        zIndex: DM_PRIVATE_IMAGE_LIGHTBOX_Z,
        cursor: "zoom-out",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Photo"
      onClick={handleBackdropClick}
    >
      <div className="flex min-h-0 w-full flex-1 flex-col gap-4">
        <div
          ref={swipeContentRef}
          className="flex min-h-0 min-w-0 flex-1 flex-col pt-[max(8px,env(safe-area-inset-top,0px))]"
          role="presentation"
        >
          {readySrc ? (
            <Swiper
              key={readySrc}
              modules={[Zoom]}
              zoom={ZOOM_OPTS}
              slidesPerView={1}
              spaceBetween={0}
              speed={420}
              threshold={14}
              longSwipesRatio={0.32}
              resistanceRatio={0.75}
              onSwiper={(s) => {
                swiperRef.current = s;
              }}
              onZoomChange={(_s, scale) => {
                zoomScaleRef.current =
                  typeof scale === "number" && Number.isFinite(scale)
                    ? scale
                    : 1;
              }}
              className="dm-private-lightbox-swiper h-full min-h-0 w-full [&_.swiper-slide]:box-border [&_.swiper-slide]:h-full"
              style={{ height: "100%" }}
            >
              <SwiperSlide>
                <div className="flex h-full w-full items-center justify-center">
                  <div className="swiper-zoom-container flex h-fit max-h-full w-fit max-w-full items-center justify-center">
                    <img
                      src={readySrc}
                      alt="Photo"
                      className="max-h-[min(88vh,calc(100dvh-env(safe-area-inset-top)-var(--safe-area-bottom-layout)-88px))] max-w-[96vw] object-contain select-none"
                      draggable={false}
                      onError={() => {
                        recoverFromLoadFailure();
                      }}
                    />
                  </div>
                </div>
              </SwiperSlide>
            </Swiper>
          ) : (
            <div className="flex h-full w-full items-center justify-center px-6">
              <p
                className="text-center text-[15px] text-white/75"
                role="status"
                data-dm-private-lightbox-status=""
              >
                {statusLabel ?? "Photo unavailable"}
              </p>
            </div>
          )}
        </div>

        <div
          className="pointer-events-auto flex shrink-0 items-center justify-center gap-4 px-3 pb-[max(12px,var(--safe-area-bottom-layout))]"
          role="presentation"
        >
          {showSave ? (
            <button
              type="button"
              data-dm-private-lightbox-save=""
              onClick={(e) => {
                e.stopPropagation();
                void handleSave();
              }}
              disabled={saveDisabled}
              aria-label={exporting ? "Saving photo…" : "Save photo"}
              aria-busy={exporting || undefined}
              className="grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 disabled:pointer-events-none disabled:opacity-40"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M12 3v12" />
                <path d="m7 10 5 5 5-5" />
                <path d="M5 21h14" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            data-dm-private-lightbox-close=""
            onClick={(e) => {
              e.stopPropagation();
              finishClose();
            }}
            aria-label="Close"
            className="grid h-11 w-11 place-items-center rounded-full bg-white/15 text-xl leading-none text-white hover:bg-white/25"
          >
            ×
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
