import { useEffect, useRef, useState } from "react";
import {
  isDmImageExpired,
  signedUrlNeedsRefresh,
} from "../../lib/dmImage/clientPolicy";
import {
  displayUrlForPrivateView,
  getDmPrivateSignedView,
  getDmSenderImagePreview,
  invalidateDmPrivateSignedView,
  releaseDmSenderImagePreview,
  setDmPrivateSignedView,
  type DmPrivateImageFailureKind,
  type DmPrivateSignedView,
} from "../../lib/dmImage/privateImageCache";
import {
  dmImageSignFlushInFlight,
  invalidateDmImageUrl,
  loadSignedPrivateImage,
} from "../../lib/dmImage/privateImageSign";
import type { MessageRow } from "../../api/services/messaging";

export { dmImageSignFlushInFlight, invalidateDmImageUrl };

const TRANSIENT_RETRY_MS = 15_000;

type DmImageBubbleProps = {
  message: MessageRow;
  mine: boolean;
  viewerUserId: string | null;
  /** Eager-decode only the newest tip photo; older history stays lazy. */
  preferEager?: boolean;
  /**
   * M5.6A/B: short-tap opens the private fullscreen viewer.
   * Passes a hint URL; the viewer re-authorizes via sign when needed.
   */
  onOpenImage?: (src: string) => void;
};

function failureLabel(kind: DmPrivateImageFailureKind | null): string {
  if (kind === "download_failure") return "Couldn't load photo";
  if (kind === "not_readable") return "Photo unavailable";
  return "Photo unavailable";
}

export default function DmImageBubble({
  message,
  mine,
  viewerUserId,
  preferEager = false,
  onOpenImage,
}: DmImageBubbleProps) {
  const viewer = (viewerUserId ?? "").trim();
  const expiredFromMetadata = isDmImageExpired(message, Date.now());
  const senderPreview = viewer
    ? getDmSenderImagePreview(viewer, message.id)
    : null;

  const [view, setView] = useState<DmPrivateSignedView | null>(() =>
    expiredFromMetadata || !viewer
      ? null
      : getDmPrivateSignedView(viewer, message.id, Date.now())
  );
  const [signGeneration, setSignGeneration] = useState(0);
  const [imageLoadAttempt, setImageLoadAttempt] = useState(0);
  const previewReleasedRef = useRef(false);

  useEffect(() => {
    previewReleasedRef.current = false;
  }, [message.id]);

  useEffect(() => {
    if (expiredFromMetadata || !viewer) return;
    let cancelled = false;
    void loadSignedPrivateImage(viewer, message.id).then((next) => {
      if (!cancelled) setView(next);
    });
    return () => {
      cancelled = true;
    };
  }, [expiredFromMetadata, viewer, message.id, signGeneration]);

  useEffect(() => {
    if (!viewer || !view?.failureKind || view.expired) return;
    const delay = Math.max(1_000, view.refreshAfter - Date.now());
    const timer = window.setTimeout(() => {
      invalidateDmPrivateSignedView(viewer, message.id);
      setImageLoadAttempt(0);
      setSignGeneration((value) => value + 1);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [viewer, message.id, view]);

  useEffect(() => {
    if (!viewer || !view || view.expired || view.failureKind) return;
    if (!Number.isFinite(view.refreshAfter)) return;
    if (!view.url && view.objectUrl) return;
    const delay = Math.max(1_000, view.refreshAfter - Date.now());
    const timer = window.setTimeout(() => {
      if (view.url && signedUrlNeedsRefresh(view.refreshAfter, Date.now())) {
        invalidateDmPrivateSignedView(viewer, message.id);
        setSignGeneration((value) => value + 1);
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [viewer, message.id, view]);

  const frame = mine
    ? "bg-amber-50/80 ring-amber-200/55 app-dark:bg-amber-400/15 app-dark:ring-amber-400/25"
    : "bg-[var(--surface-2)] ring-black/[0.06] app-dark:ring-white/[0.08]";

  if (expiredFromMetadata || view?.expired) {
    return (
      <div
        data-dm-image-bubble=""
        data-dm-image-expired=""
        className={`flex h-28 w-44 items-center justify-center rounded-[1.15rem] px-3 text-center text-[13px] text-[var(--text)]/70 ring-1 ${frame}`}
      >
        Photo expired
      </div>
    );
  }

  const signedDisplayUrl = displayUrlForPrivateView(view);
  const showUrl = signedDisplayUrl || senderPreview;

  if (!showUrl) {
    if (!view?.failureKind) {
      return (
        <div
          data-dm-image-bubble=""
          className={`dm-photo-shimmer h-28 w-44 rounded-[1.15rem] ring-1 ${frame}`}
          role="status"
          aria-label="Loading photo"
        />
      );
    }
    return (
      <div
        data-dm-image-bubble=""
        className={`flex h-28 w-44 items-center justify-center rounded-[1.15rem] px-3 text-center text-[13px] text-[var(--text)]/70 ring-1 ${frame}`}
      >
        <button
          type="button"
          className="underline"
          onClick={() => {
            if (viewer) invalidateDmPrivateSignedView(viewer, message.id);
            setImageLoadAttempt(0);
            setSignGeneration((value) => value + 1);
          }}
        >
          {failureLabel(view.failureKind)}
        </button>
      </div>
    );
  }

  const usingSenderPreviewOnly = !signedDisplayUrl && !!senderPreview;
  const canOpen = typeof onOpenImage === "function" && !!showUrl;

  return (
    <img
      data-dm-image-bubble=""
      data-dm-image-openable={canOpen ? "true" : undefined}
      src={showUrl}
      alt="Photo"
      decoding="async"
      loading={preferEager || !!senderPreview ? "eager" : "lazy"}
      draggable={false}
      role={canOpen ? "button" : undefined}
      tabIndex={canOpen ? 0 : undefined}
      className={`block max-h-64 max-w-full rounded-[1.15rem] object-contain ring-1 ${frame} ${
        canOpen ? "cursor-zoom-in" : ""
      }`}
      onClick={
        canOpen
          ? (e) => {
              e.stopPropagation();
              onOpenImage(showUrl);
            }
          : undefined
      }
      onKeyDown={
        canOpen
          ? (e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              e.stopPropagation();
              onOpenImage(showUrl);
            }
          : undefined
      }
      onLoad={() => {
        if (!viewer || usingSenderPreviewOnly || previewReleasedRef.current) {
          return;
        }
        // Authorized image painted — drop sender preview. Do not re-fetch/decode.
        previewReleasedRef.current = true;
        releaseDmSenderImagePreview(viewer, message.id);
      }}
      onError={() => {
        if (usingSenderPreviewOnly) return;
        if (!viewer) return;
        if (imageLoadAttempt >= 1) {
          setDmPrivateSignedView(viewer, message.id, {
            url: null,
            objectUrl: null,
            expired: false,
            refreshAfter: Date.now() + TRANSIENT_RETRY_MS,
            failureKind: "download_failure",
          });
          setView({
            url: null,
            objectUrl: null,
            expired: false,
            refreshAfter: Date.now() + TRANSIENT_RETRY_MS,
            failureKind: "download_failure",
          });
          return;
        }
        invalidateDmPrivateSignedView(viewer, message.id);
        setImageLoadAttempt((value) => value + 1);
        setSignGeneration((value) => value + 1);
      }}
    />
  );
}
