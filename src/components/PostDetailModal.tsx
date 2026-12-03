import {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  type PointerEvent,
} from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import { getPostByIdOptimized } from "../api/queries/getPostById";
import PostDetailBody, { type Post } from "./detail/PostDetailBody";
import PostDetailSkeleton from "./skeletons/PostDetailSkeleton";
import FeedLoadErrorState from "./ui/FeedLoadErrorState";
import { supabase } from "../lib/supabaseClient";
import { trackPostDetailOpen } from "../lib/usageAnalytics";
import { onPostChanged } from "../lib/postEvents";
import { applyPostPatch } from "../lib/applyPostPatch";
import { applyPendingPostPatchToItem } from "../lib/pendingPostPatches";
import {
  onProfileAuthorDisplayUpdated,
  patchPostAuthorForProfileUpdate,
} from "../lib/profileAuthorSync";
import { mergeUiCriticalPostFields } from "../lib/mergeUiCriticalPostFields";
import { PostDetailDismissContext } from "../context/PostDetailDismissContext";
import { isNativeApp } from "../lib/storage/utils/capacitorDetection";
import { appHomePath } from "../lib/webAppRouting";
import { subscribeAndroidPostDetailModalBack } from "../lib/androidPostDetailModalBack";
import { shouldSuppressUnderlyingBackForPairUpPhotoPrompt } from "../lib/pairUpPhotoPromptStore";
import { useCreateKeyboardInset } from "../hooks/useCreateKeyboardInset";
import { useOverlayEdgeSwipeDismiss } from "../hooks/useOverlayEdgeSwipeDismiss";
import { useOverlayContentSwipeDismiss } from "../hooks/useOverlayContentSwipeDismiss";
import { useOverlayBackgroundScrollLock } from "../hooks/useOverlayBackgroundScrollLock";
import { blurActiveEditableFirst } from "../lib/blurActiveEditableFirst";
import type { PostDetailNavigateState } from "../lib/postDetailNavigationState";
import { scrollCommentsSectionIntoView } from "../lib/postDetailCommentsScroll";
import { scheduleStabilizedLocationScroll } from "../lib/postDetailLocationScroll";
import { getPostDetailModalCommentScrollPaddingBottom } from "../hooks/usePostDetailCommentLayout";

/** Conservative: exclude comments, composer host, inputs, controls, and tagged interactive regions. */
const POST_DETAIL_CONTENT_SWIPE_EXCLUDE_SELECTOR = [
  "[data-no-overlay-swipe]",
  "[data-post-detail-modal-composer-host]",
  "[data-post-detail-modal-composer-host] *",
  "input",
  "textarea",
  "select",
  '[contenteditable="true"]',
  "button",
  '[role="button"]',
  "a[href]",
  "[data-rsvp]",
  "[data-rsvp] *",
  "[data-post-menu]",
  "[data-post-menu] *",
  "[data-sticky-post-actions]",
  "[data-sticky-post-actions] *",
  "[data-hashtag-row]",
  "[data-hashtag-row] *",
  "[data-media-control]",
  "[data-media-control] *",
  "[data-carousel-control]",
  "[data-carousel-control] *",
  "[data-image-control]",
  "[data-image-control] *",
].join(", ");

export default function PostDetailModal() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as PostDetailNavigateState | null;
  const backgroundLocation = state?.backgroundLocation;
  const initialPost = state?.initialPost;
  /** Feed comment icon: scroll comments into view; does not imply composer focus. */
  const shouldScrollToCommentsOnOpen = Boolean(
    state?.scrollToComments ?? state?.focusCommentComposer,
  );
  /** Feed location pin: scroll published Location section into view. */
  const shouldScrollToLocationOnOpen = Boolean(state?.scrollToLocation);
  /** Rare explicit opt-in only; outside comment icon never sets this. */
  const shouldAutoFocusComposer = Boolean(state?.autoFocusCommentComposer);

  const hasMatchingInitialPost = !!id && !!initialPost && initialPost.id === id;
  const [post, setPost] = useState<Post | null>(() => {
    if (hasMatchingInitialPost) {
      return applyPendingPostPatchToItem(
        initialPost as Record<string, unknown> & { id?: string },
      ) as Post;
    }
    return null;
  });
  const [loading, setLoading] = useState(!hasMatchingInitialPost);
  const [error, setError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const [composerFocused, setComposerFocused] = useState(false);

  /** DOM mount for `FloatingCommentInput` portaled outside `[data-post-detail-modal-scroll]`. */
  const [modalComposerHostEl, setModalComposerHostEl] =
    useState<HTMLDivElement | null>(null);
  const attachModalComposerHost = useCallback((node: HTMLDivElement | null) => {
    setModalComposerHostEl((prev) => (prev === node ? prev : node));
  }, []);

  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closingRef = useRef(false);
  const playAnimatedDismissRef = useRef<() => void>(() => {});
  const composerFocusedRef = useRef(false);
  const blurBackdropClickRef = useRef(false);
  /** One scroll-to-comments per modal open when arriving from feed comment control. */
  const focusCommentsScrollDoneRef = useRef(false);
  /** One scroll-to-location per modal open when arriving from feed location pin. */
  const focusLocationScrollDoneRef = useRef(false);

  /** PV2B.1: PublishedMediaFullscreenViewer nested over Detail. */
  const [publishedMediaFullscreenOpen, setPublishedMediaFullscreenOpen] =
    useState(false);
  const publishedMediaFullscreenOpenRef = useRef(false);
  const publishedMediaFullscreenCloseRef = useRef<(() => void) | null>(null);
  /** Pass 3E: Detail → Feed playback capture before route leave. */
  const feedReturnPlaybackCaptureRef = useRef<(() => void) | null>(null);
  /** Same-gesture click-through guard after fullscreen closes (ms epoch). */
  const clickThroughGuardUntilRef = useRef(0);
  const CLICK_THROUGH_GUARD_MS = 320;

  const { keyboardInsetPx: modalKeyboardInsetPx, keyboardOpen } =
    useCreateKeyboardInset();

  const registerFeedReturnPlaybackCapture = useCallback(
    (capture: (() => void) | null) => {
      feedReturnPlaybackCaptureRef.current = capture;
    },
    [],
  );

  const handleClose = useCallback(() => {
    // Pass 3E: capture while Detail tree is still mounted.
    try {
      feedReturnPlaybackCaptureRef.current?.();
    } catch {
      /* ignore capture errors */
    }
    if (backgroundLocation) {
      // Do not use navigate(-1): after edit→republish the previous history entry is often
      // /create/... — go to the real underlying tab (home/profile) instead.
      const { pathname, search, hash, state: bgState } = backgroundLocation;
      navigate(
        { pathname, search: search ?? "", hash: hash ?? "" },
        { state: bgState, replace: true },
      );
    } else {
      // Cold/shared opens may omit backgroundLocation — return to app Home
      // (web `/app`, native `/`), not marketing `/` on web.
      navigate(appHomePath(), { replace: true });
    }
  }, [navigate, backgroundLocation]);

  useEffect(() => {
    const postId = id?.trim();
    if (!postId) return;
    trackPostDetailOpen(postId);
  }, [id]);

  useEffect(() => {
    composerFocusedRef.current = composerFocused;
  }, [composerFocused]);

  useEffect(() => {
    publishedMediaFullscreenOpenRef.current = publishedMediaFullscreenOpen;
  }, [publishedMediaFullscreenOpen]);

  const isClickThroughGuardActive = useCallback(() => {
    return performance.now() < clickThroughGuardUntilRef.current;
  }, []);

  const armPublishedMediaFullscreenClickThroughGuard = useCallback(() => {
    clickThroughGuardUntilRef.current =
      performance.now() + CLICK_THROUGH_GUARD_MS;
  }, []);

  const registerPublishedMediaFullscreenClose = useCallback(
    (close: (() => void) | null) => {
      publishedMediaFullscreenCloseRef.current = close;
    },
    [],
  );

  const tryConsumePublishedMediaFullscreenBack = useCallback(() => {
    if (!publishedMediaFullscreenOpenRef.current) return false;
    // Eager clear so a second dismiss in the same turn cannot race Detail close.
    publishedMediaFullscreenOpenRef.current = false;
    publishedMediaFullscreenCloseRef.current?.();
    return true;
  }, []);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  /** Overlay route: keep underlying tab (window scroll) from moving behind the sheet. */
  useOverlayBackgroundScrollLock(true);

  useEffect(() => {
    closingRef.current = false;
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    focusCommentsScrollDoneRef.current = false;
    focusLocationScrollDoneRef.current = false;
  }, [id]);

  useEffect(() => {
    if (
      !shouldScrollToCommentsOnOpen ||
      !post ||
      focusCommentsScrollDoneRef.current
    )
      return;
    focusCommentsScrollDoneRef.current = true;
    const t = window.setTimeout(() => {
      scrollCommentsSectionIntoView({
        isModal: true,
        behavior: "smooth",
        block: "nearest",
      });
    }, 120);
    return () => clearTimeout(t);
  }, [shouldScrollToCommentsOnOpen, post?.id]);

  useEffect(() => {
    if (
      !shouldScrollToLocationOnOpen ||
      !post ||
      focusLocationScrollDoneRef.current
    )
      return;
    focusLocationScrollDoneRef.current = true;
    const handle = scheduleStabilizedLocationScroll({ isModal: true });
    return () => handle.cancel();
  }, [shouldScrollToLocationOnOpen, post?.id]);

  const hasMatching = !!id && !!initialPost && initialPost.id === id;
  useEffect(() => {
    setPost(
      hasMatching
        ? (applyPendingPostPatchToItem(
            initialPost as Record<string, unknown> & { id?: string },
          ) as Post)
        : null,
    );
    setLoading(!hasMatching);
    setError(null);
  }, [id, initialPost, hasMatching]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!id || id.startsWith("draft-")) {
        setLoading(false);
        return;
      }
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const viewerUserId = session?.user?.id || null;
        const result = await getPostByIdOptimized(id, viewerUserId);

        if (!cancelled) {
          if (result.error || !result.data) {
            setError(result.error?.message || "Not found");
            setPost((prev) => (prev?.id === id ? prev : null));
          } else {
            const next = result.data as any;
            setPost((prev) => {
              if (!prev) return result.data as Post;
              const nextHasMedia =
                Array.isArray(next.activities) &&
                next.activities.some((a: any) => (a?.images?.length ?? 0) > 0);
              const prevHasMedia =
                Array.isArray(prev.activities) &&
                prev.activities.some((a: any) => (a?.images?.length ?? 0) > 0);
              const activities = nextHasMedia
                ? next.activities
                : prevHasMedia
                ? prev.activities
                : next.activities ?? prev.activities ?? [];
              const merged = mergeUiCriticalPostFields(prev, next);
              return { ...merged, activities } as Post;
            });
            setError(null);
          }
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message ?? "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, loadAttempt]);

  useEffect(() => {
    const cleanup = onPostChanged((e) => {
      const { postId: changedPostId, patch } = e.detail;
      setPost((prev) => {
        if (!prev || prev.id !== changedPostId) return prev;
        return applyPostPatch(prev as Record<string, unknown>, patch) as Post;
      });
    });
    return cleanup;
  }, []);

  useEffect(() => {
    const cleanup = onProfileAuthorDisplayUpdated((profile) => {
      setPost((prev) => {
        if (!prev) return prev;
        const patched = patchPostAuthorForProfileUpdate(
          prev as Record<string, unknown>,
          profile,
        );
        return patched ? (patched as Post) : prev;
      });
    });
    return cleanup;
  }, []);

  const finishDismiss = useCallback(
    (navDelayMs: number = 0) => {
      if (closingRef.current) return;
      closingRef.current = true;
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      exitTimerRef.current = setTimeout(() => {
        const runClose = () => {
          handleClose();
          closingRef.current = false;
        };
        // Native WebViews: let the compositor present the last transition frame before routing.
        if (isNativeApp()) {
          requestAnimationFrame(() => {
            requestAnimationFrame(runClose);
          });
        } else {
          runClose();
        }
      }, navDelayMs);
    },
    [handleClose],
  );

  /**
   * Route-mounted post overlay: no CreateChooser-style `visible` deferral — keep `active` true
   * for the modal’s whole lifetime so the hook does not zero `translateX` while the sheet is
   * still on screen (avoids post-close transform reset glitch).
   */
  const parentSwipeGestureDisabled =
    composerFocused || keyboardOpen || publishedMediaFullscreenOpen;

  const { overlayMotionStyle, edgeStripProps, playAnimatedDismiss } =
    useOverlayEdgeSwipeDismiss({
      active: true,
      engageSwipe: true,
      gestureDisabled: parentSwipeGestureDisabled,
      edgeStripLeftInsetPx: isNativeApp() ? 8 : 12,
      /** Narrow true-edge strip only — do not reuse invite overlay 42vw / 180px (blocks Reply taps). */
      edgeStripZClass: "z-[32]",
      /**
       * Horizontal edge swipe / programmatic dismiss: hook waits COMMIT_NAV_DELAY_MS, then
       * navigate via the same pipeline as before (no upward sheet motion).
       */
      onDismiss: () => finishDismiss(0),
      tryConsumeDismissLayer: tryConsumePublishedMediaFullscreenBack,
    });

  const { panelSwipeProps, contentSwipeMotionStyle } =
    useOverlayContentSwipeDismiss({
      active: true,
      engageSwipe: true,
      gestureDisabled: parentSwipeGestureDisabled,
      startZoneMaxXVw: 0.45,
      startZoneMaxPx: 180,
      leftInsetPx: isNativeApp() ? 8 : 12,
      excludeSelector: POST_DETAIL_CONTENT_SWIPE_EXCLUDE_SELECTOR,
      commitThresholdPx: 48,
      horizontalLockPx: 12,
      onSwipeCommit: playAnimatedDismiss,
    });

  const effectiveOverlayMotionStyle = contentSwipeMotionStyle
    ? { ...overlayMotionStyle, ...contentSwipeMotionStyle }
    : overlayMotionStyle;

  useEffect(() => {
    playAnimatedDismissRef.current = playAnimatedDismiss;
  }, [playAnimatedDismiss]);

  useEffect(() => {
    return subscribeAndroidPostDetailModalBack(() => {
      if (tryConsumePublishedMediaFullscreenBack()) return;
      if (shouldSuppressUnderlyingBackForPairUpPhotoPrompt()) return;
      if (closingRef.current) return;
      if (isClickThroughGuardActive()) return;
      if (composerFocusedRef.current) {
        const ae = document.activeElement as HTMLElement | null;
        if (
          ae &&
          (ae.tagName === "INPUT" ||
            ae.tagName === "TEXTAREA" ||
            ae.isContentEditable)
        ) {
          ae.blur();
          return;
        }
      }
      playAnimatedDismissRef.current();
    });
  }, [isClickThroughGuardActive, tryConsumePublishedMediaFullscreenBack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Fullscreen Escape uses capture + stopPropagation; still guard parent.
      if (tryConsumePublishedMediaFullscreenBack()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (shouldSuppressUnderlyingBackForPairUpPhotoPrompt()) return;
      if (isClickThroughGuardActive()) return;
      playAnimatedDismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isClickThroughGuardActive,
    playAnimatedDismiss,
    tryConsumePublishedMediaFullscreenBack,
  ]);

  const noopDismissPointer = useCallback(
    (_e: PointerEvent<HTMLButtonElement>) => {},
    [],
  );

  const modalScrollPaddingBottom = useMemo(
    () => getPostDetailModalCommentScrollPaddingBottom(modalKeyboardInsetPx),
    [modalKeyboardInsetPx],
  );

  const dismissContextValue = useMemo(
    () => ({
      setComposerFocused,
      modalKeyboardInsetPx,
      setPublishedMediaFullscreenOpen,
      registerPublishedMediaFullscreenClose,
      armPublishedMediaFullscreenClickThroughGuard,
      registerFeedReturnPlaybackCapture,
      /** Swipe-up handle removed — keep shape so FloatingCommentInput types stay valid. */
      dismissHandle: {
        visible: false,
        pressed: false,
        onPointerDown: noopDismissPointer,
        onPointerMove: noopDismissPointer,
        onPointerUp: noopDismissPointer,
        onPointerCancel: noopDismissPointer,
        onLostPointerCapture: noopDismissPointer,
      },
    }),
    [
      armPublishedMediaFullscreenClickThroughGuard,
      modalKeyboardInsetPx,
      noopDismissPointer,
      registerPublishedMediaFullscreenClose,
      registerFeedReturnPlaybackCapture,
    ],
  );

  return (
    <PostDetailDismissContext.Provider value={dismissContextValue}>
      <div
        className="fixed inset-0 z-[120] flex flex-col pointer-events-none"
        style={{
          bottom: "calc(-1 * var(--safe-area-bottom-layout))",
          ...effectiveOverlayMotionStyle,
        }}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="pointer-events-auto absolute inset-0 z-0 cursor-default"
          style={{
            backgroundColor: "rgba(0,0,0,0.55)",
            opacity: 1,
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
          }}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (closingRef.current) return;
            if (publishedMediaFullscreenOpenRef.current) return;
            if (isClickThroughGuardActive()) return;
            if (!blurActiveEditableFirst()) return;
            blurBackdropClickRef.current = true;
            e.preventDefault();
          }}
          onClick={(e) => {
            if (e.target !== e.currentTarget) return;
            if (closingRef.current) return;
            if (publishedMediaFullscreenOpenRef.current) return;
            if (isClickThroughGuardActive()) {
              blurBackdropClickRef.current = false;
              return;
            }
            if (blurBackdropClickRef.current) {
              blurBackdropClickRef.current = false;
              return;
            }
            playAnimatedDismiss();
          }}
          aria-hidden
        />

        <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 justify-center">
          <div className="pointer-events-auto flex h-full min-h-0 w-full max-w-[640px] flex-col">
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-2xl bg-[var(--bg)] shadow-xl safe-area-inset-bottom">
              <div
                ref={attachModalComposerHost}
                className="pointer-events-none absolute inset-0 z-[25]"
                data-post-detail-modal-composer-host
              />
              <div
                {...panelSwipeProps}
                className="min-h-0 flex-1 overflow-y-auto [-webkit-overflow-scrolling:touch]"
                data-post-detail-modal-scroll
                style={{ touchAction: "pan-y" }}
              >
                <div className="relative px-4 pb-6">
                  {(loading || (error && !post)) && (
                    <button
                      type="button"
                      onClick={playAnimatedDismiss}
                      className="absolute top-3 right-3 z-50 h-9 w-9 rounded-full bg-black/60 backdrop-blur flex items-center justify-center text-white hover:bg-black/75"
                      aria-label="Close"
                    >
                      ×
                    </button>
                  )}
                  {loading && !post && <PostDetailSkeleton />}
                  {error && !post && (
                    <FeedLoadErrorState
                      title="We couldn't load this post"
                      body="Check your connection and try again."
                      onRetry={() => {
                        setError(null);
                        setLoading(true);
                        setLoadAttempt((n) => n + 1);
                      }}
                    />
                  )}
                  {post && (
                    <>
                      <PostDetailBody
                        post={post}
                        onClose={playAnimatedDismiss}
                        autoFocusCommentComposer={shouldAutoFocusComposer}
                        modalComposerPortalHost={modalComposerHostEl}
                      />
                      <div
                        data-post-detail-modal-composer-reserve
                        data-no-overlay-swipe
                        aria-hidden
                        className="pointer-events-none shrink-0"
                        style={{ height: modalScrollPaddingBottom }}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div {...edgeStripProps} />
      </div>
    </PostDetailDismissContext.Provider>
  );
}
