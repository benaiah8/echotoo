// PERF: Optimized post component with image optimization
import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Paths } from "../router/Paths";
import { supabase } from "../lib/supabaseClient";
import MediaCarousel from "./MediaCarousel";
import PublishedMediaSurface from "./PublishedMediaSurface";
import Avatar from "./ui/Avatar";
import PostMenu from "./ui/PostMenu";
import InviteDrawer from "./ui/InviteDrawer";
import PostActions from "./ui/PostActions";
import SaveButton from "./ui/SaveButton";
import { PostFeedHeaderMeta } from "./ui/PostFeedSurfaceMeta";
import { getPostForEdit } from "../api/services/posts";
import {
  buildCanonicalEditPostData,
  createEditActivitiesHref,
} from "../lib/editPostBootstrap";
import { runOwnerPublishedEditOpen } from "../lib/openOwnerPublishedEdit";
import toast from "react-hot-toast";

import { imgUrlPublic } from "../lib/img";
import { prefetchProfile } from "../lib/prefetch";
import { preloadImages } from "../lib/imageOptimization";
import {
  listCardDetachedPreloadEnabled,
  noteListCardDetachedPreloadStart,
} from "../lib/listCardDetachedPreload";
import { getAppliedIsolationMode } from "../lib/iosStabilityDiagnostics";
import { mediaPlaceholderPulseClass } from "../lib/staticMediaLoadStates";
import { useHomeMinimalPresentation } from "../lib/homeMinimalPresentation";
import { buildCarouselImages } from "../lib/carouselImages";
import { extractV4KeyInfoValues } from "../lib/createFlowV4KeyInfo";
import { getPublishedCarrierSlot0Location } from "../lib/createFlowMeaningfulActivity";
import { hasV4VisibleLocation } from "../lib/createFlowLocation";
import PostV4KeyDetailsFeed from "./PostV4KeyDetailsFeed";
import PostV4KeyDetailsFlat from "./PostV4KeyDetailsFlat";
import PostCaptionText from "./PostCaptionText";
import { getViewerId } from "../api/services/follows";
import { getFollowStatus } from "../api/services/follows";
import {
  getCachedFollowStatus,
  setCachedFollowStatus,
} from "../lib/followStatusCache";
import {
  getCachedActivities,
  isActivitiesPending,
  subscribeActivitiesCache,
} from "../lib/activitiesCache";
import { type BatchLoadResult } from "../types/legacy";
import { type FeedItem } from "../api/queries/getPublicFeed";
import { normalizeLatestCommentPreview } from "../lib/latestCommentPreview";
import { HOME_EVENT_TIMEZONE } from "../lib/homeFeedConstants";
import { getPostScheduleLabel } from "../lib/postScheduleLabel";
import { requestManager } from "../lib/requestManager";
import { RootState } from "../app/store";
import { setAuthModal } from "../reducers/modalReducer";
import ReportModal from "./ui/ReportModal";
import PostInterestPreferencesHost from "./post/PostInterestPreferencesHost";
import {
  buildPostReportDraftFromFeedItem,
  type ReportDraft,
} from "../types/report";
import { isHomeInterestPrefsBackendEnabled } from "../lib/homeInterestPrefsGate";
import { normalizePostInterestTags } from "../lib/postInterestPreferences";
import {
  getPublishedMediaCache,
  publishedMediaViewerKey,
  releaseAllPublishedListVideoOwnership,
  resolvePublishedMediaCover,
  ensurePublishedMediaCacheForDetailHandoff,
  ensureLegacyGalleryHandoffFromUrls,
  isPublishedMediaOrder,
  isPublishedVideoOnly,
  capturePublishedVideoListToDetailHandoff,
  latchPublishedListHandoffOrigin,
  type PublishedVideoListHandoffOrigin,
} from "../lib/publishedMedia";
import type { PublishedVideoPlaybackSnapshot } from "../lib/publishedMedia";
import {
  readBrowserLocationSnapshot,
  type PostDetailNavigateState,
} from "../lib/postDetailNavigationState";

function preloadListCardImages(urls: string[], suppress: boolean): void {
  if (suppress) return;
  if (!listCardDetachedPreloadEnabled(getAppliedIsolationMode())) return;
  noteListCardDetachedPreloadStart(urls.length);
  void preloadImages(urls).catch(() => {});
}

/** In-memory set of postIds we've attempted fallback for (avoids loops + repeat requests) */
const fallbackAttemptedPostIds = new Set<string>();

/** In-flight dedupe: postId -> Promise so multiple renders can't fire multiple per-post fetches */
const perPostFetchInFlight = new Map<
  string,
  Promise<Array<{ images: string[] | null; order_idx: number | null }>>
>();

/** TEMP — paste target post UUID; remove after RSVP feed diagnosis */
const DEBUG_RSVP_POST_ID = "";

function visibleListCaption(caption: string | null | undefined): string | null {
  const raw = caption ?? "";
  const t = raw.trim();
  if (!t || t === "(no caption)") return null;
  return raw;
}

/** Card caption preview: 3 full lines with media, 10 without. `… more` only when overflowing. */
function PostCardCaption({
  text,
  hasMedia,
  onOpen,
  className = "mt-3",
}: {
  text: string;
  hasMedia: boolean;
  onOpen: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [overflows, setOverflows] = useState(false);
  const lineClampClass = hasMedia ? "line-clamp-3" : "line-clamp-10";
  const { postObserversEnabled } = useHomeMinimalPresentation();

  useLayoutEffect(() => {
    if (!postObserversEnabled) {
      setOverflows(false);
      return;
    }
    const el = ref.current;
    if (!el) {
      setOverflows(false);
      return;
    }
    const update = () => {
      const next = el.scrollHeight > el.clientHeight + 1;
      setOverflows((prev) => (prev === next ? prev : next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, hasMedia, postObserversEnabled]);

  return (
    <div
      className={`relative cursor-pointer ${className}`.trim()}
      onClick={() => onOpen()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <p
        ref={ref}
        className={`${lineClampClass} whitespace-pre-wrap break-words text-left text-[13px] leading-snug text-[var(--text)]/90`}
      >
        <PostCaptionText text={text} stopLinkPropagation />
      </p>
      {overflows ? (
        <span
          className="pointer-events-none absolute bottom-0 right-0 bg-[var(--bg)] pl-1.5 text-[13px] leading-snug text-[var(--text)]/45"
          aria-hidden
        >
          … more
        </span>
      ) : null}
    </div>
  );
}

/** Compact latest-comment social proof under caption; `… more` opens Detail comments (no inline expand). */
function PostCardCommentPreview({
  authorLabel,
  text,
  onOpen,
}: {
  authorLabel: string;
  text: string;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [overflows, setOverflows] = useState(false);
  const { postObserversEnabled } = useHomeMinimalPresentation();

  useLayoutEffect(() => {
    if (!postObserversEnabled) {
      setOverflows(false);
      return;
    }
    const el = ref.current;
    if (!el) {
      setOverflows(false);
      return;
    }
    const update = () => {
      const next = el.scrollHeight > el.clientHeight + 1;
      setOverflows((prev) => (prev === next ? prev : next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [authorLabel, text, postObserversEnabled]);

  return (
    <button
      type="button"
      className="relative w-full min-w-0 text-left touch-manipulation"
      aria-label="View comments"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <p
        ref={ref}
        className="line-clamp-2 min-w-0 break-words text-xs leading-snug text-[var(--text)]/70"
      >
        <span className="font-medium text-[var(--text)]/88">{authorLabel}</span>{" "}
        <span className="font-normal text-[var(--text)]/62">{text}</span>
      </p>
      {overflows ? (
        <span
          className="pointer-events-none absolute bottom-0 right-0 bg-[var(--bg)] pl-1.5 text-xs leading-snug text-[var(--text)]/45"
          aria-hidden
        >
          … more
        </span>
      ) : null}
    </button>
  );
}

type PostProps = {
  postId: string;
  caption: string | null;
  createdAt: string;
  type?: "experience" | "hangout"; // NEW: post type for navigation
  isOwner?: boolean; // NEW: whether this is the current user's own post
  /** After PostMenu successfully deletes — list removal is handled via `post:deleted`; use this for extra cleanup only. */
  onDelete?: () => void;
  status?: "draft" | "published"; // NEW: post status for visual indicators
  isDraft?: boolean; // NEW: whether this is a draft from localStorage
  isAnonymous?: boolean; // NEW: whether the author is anonymous
  anonymousName?: string | null; // NEW: anonymous name for anonymous posts
  anonymousAvatar?: string | null; // NEW: anonymous avatar for anonymous posts
  selectedDates?: string[] | null; // NEW: event dates for hangouts
  // [OPTIMIZATION: Phase 1 - PostgreSQL] Full FeedItem with PostgreSQL data
  post?: FeedItem;
  // [OPTIMIZATION: Phase 1 - Batch] Batched data for components (fallback for backward compatibility)
  batchedData?: BatchLoadResult | null;
  // Optional props passed from FeedItem (used when post is provided)
  tags?: string[] | null;
  followStatus?: "none" | "pending" | "following" | "friends";
  isLiked?: boolean;
  isSaved?: boolean;
  commentCount?: number;
  rsvpData?: FeedItem["rsvp_data"];
  /** When false, multi-image feed carousel autoplay is paused (hidden tab / inactive profile sub-tab). */
  slideshowHostVisible?: boolean;
  /** Home date-filter matched Addis YYYY-MM-DD for the schedule label. */
  matchedScheduleDayKey?: string | null;
  /**
   * Pass 3F: stable list origin for video-only playback handoff.
   * Home/Profile must pass this so overlay `/experience/:id` cannot flip the surface.
   */
  publishedListOrigin?: "feed" | "profile";
  /**
   * Phase A.1: stable list-host id for coordinator ownership (not visibility).
   * Does not change when the tab hides — Post.memo need not compare it for hide/show.
   */
  listVideoHostId?: string | null;

  authorId: string; // profile id (for FollowButton)
  author: {
    id: string;
    username: string | null;
    display_name: string | null;
    avatar_url: string | null;
    /** Already loaded with the profile. Absent on feed rows that do not carry it. */
    echo_preset?: string | null;
  } | null;
};

function Post({
  postId,
  caption,
  authorId,
  author,
  createdAt,
  type = "experience", // Default to experience for backward compatibility
  isOwner = false, // Default to false for backward compatibility
  onDelete,
  status = "published", // Default to published for backward compatibility
  isDraft = false, // Default to false for backward compatibility
  isAnonymous = false, // Default to false for backward compatibility
  anonymousName = null, // Default to null for backward compatibility
  anonymousAvatar = null, // Default to null for backward compatibility
  selectedDates = null, // Default to null for backward compatibility
  post, // [OPTIMIZATION: Phase 1 - PostgreSQL] Full FeedItem with PostgreSQL data
  batchedData, // [OPTIMIZATION: Phase 1 - Batch] Fallback for backward compatibility
  tags: tagsProp = null,
  slideshowHostVisible = true,
  matchedScheduleDayKey = null,
  publishedListOrigin,
  listVideoHostId = null,
}: PostProps) {
  const navigate = useNavigate();
  const homeMinimal = useHomeMinimalPresentation();
  const postObserversEnabled = homeMinimal.postObserversEnabled;

  if (
    DEBUG_RSVP_POST_ID &&
    (postId === DEBUG_RSVP_POST_ID || post?.id === DEBUG_RSVP_POST_ID)
  ) {
    console.log("RSVP DEBUG Post render", {
      postIdProp: postId,
      postObjectId: post?.id,
      rsvp_capacity: post?.rsvp_capacity,
      typeof_rsvp_capacity: typeof post?.rsvp_capacity,
    });
  }

  // [OPTIMIZATION: Phase 4 - Prefetch] Prefetch profiles and follow status for visible post authors
  // Why: Instant profile page loads, better perceived performance
  const postRef = useRef<HTMLDivElement>(null);
  // Pass 3E: sync Feed video capture before Detail ownership release.
  const feedPlaybackCaptureRef = useRef<
    ((generation: number) => PublishedVideoPlaybackSnapshot | null) | null
  >(null);
  // [OPTIMIZATION: Phase 2.2] Ref for IntersectionObserver (fallback query only)
  const rootRef = useRef<HTMLElement | null>(null);
  const lockedNonCloudinaryRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    if (!postObserversEnabled) return;
    if (isAnonymous || isOwner || !authorId || !postRef.current) return;

    // [OPTIMIZATION: Phase 4 - Prefetch] Use Intersection Observer to prefetch when post becomes visible
    // Why: Only prefetch when post is actually visible, saves resources
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          // Post is visible, prefetch in background
          const prefetchData = async () => {
            // [OPTIMIZATION: Phase 6 - Connection] Check connection speed before prefetching
            // Why: Skip prefetching on slow connections to save bandwidth
            const { shouldSkipPrefetching } = await import(
              "../lib/connectionAware"
            );
            if (shouldSkipPrefetching()) {
              observer.disconnect();
              return;
            }
            try {
              const viewerId = await getViewerId();
              if (!viewerId || viewerId === authorId) return;

              // [OPTIMIZATION: Phase 4 - Batch] Batch prefetch follow status and privacy status
              // Why: Single API call for multiple checks, more efficient
              const [
                { getBatchFollowStatuses },
                { getCachedProfile, setCachedProfile },
                { getCachedFollowStatus },
                { setCachedFollowStatus },
              ] = await Promise.all([
                import("../api/services/follows"),
                import("../lib/profileCache"),
                import("../lib/followStatusCache"),
                import("../lib/followStatusCache"),
              ]);

              // Check if already cached
              const cachedFollow = getCachedFollowStatus(viewerId, authorId);
              const cachedProfile = getCachedProfile(authorId);

              // Prefetch follow status if not cached
              if (!cachedFollow) {
                const statuses = await getBatchFollowStatuses(viewerId, [
                  authorId,
                ]);
                if (statuses[authorId]) {
                  setCachedFollowStatus(viewerId, authorId, statuses[authorId]);
                }
              }

              // Prefetch profile if not cached
              if (!cachedProfile && author) {
                // Thin identity prime — omit member_no (unknown ≠ known-null).
                setCachedProfile({
                  id: author.id,
                  user_id: authorId,
                  username: author.username,
                  display_name: author.display_name,
                  avatar_url: author.avatar_url,
                  ...(author.echo_preset !== undefined
                    ? { echo_preset: author.echo_preset }
                    : {}),
                  bio: null,
                  xp: null,
                  instagram_url: null,
                  tiktok_url: null,
                  telegram_url: null,
                });
              }

              // Prefetch privacy status (handled by privacy filter cache)
            } catch (error) {
              // Silent fail for prefetching
              console.debug("Failed to prefetch post author data:", error);
            }
          };

          // Use requestIdleCallback for non-blocking prefetch
          if (typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(prefetchData, { timeout: 2000 });
          } else {
            setTimeout(prefetchData, 0);
          }

          // Disconnect observer after first intersection
          observer.disconnect();
        }
      },
      { rootMargin: "100px" }, // Start prefetching 100px before post is visible
    );

    observer.observe(postRef.current);

    return () => {
      observer.disconnect();
    };
  }, [authorId, isAnonymous, isOwner, author, postObserversEnabled]);

  // [OPTIMIZATION: Phase 6.2 - React] Memoize computed display name
  // Why: Prevents recalculation on every render, only recalculates when dependencies change
  const displayName = useMemo(() => {
    return isAnonymous && anonymousName
      ? anonymousName
      : author?.display_name || author?.username || "User";
  }, [isAnonymous, anonymousName, author?.display_name, author?.username]);

  const postType =
    (post?.type ?? type) === "experience" ? "experience" : "hangout";

  const scheduleLabel = useMemo(
    () =>
      getPostScheduleLabel({
        type: postType,
        createdAt: post?.created_at ?? createdAt,
        selectedDates: post?.selected_dates ?? selectedDates,
        isRecurring: post?.is_recurring,
        recurrenceDays: post?.recurrence_days,
        ...(post?.discovery_timezone
          ? { eventTimeZone: post.discovery_timezone }
          : {}),
        ...(matchedScheduleDayKey
          ? {
              matchedOccurrenceDayKey: matchedScheduleDayKey,
              timeZone: HOME_EVENT_TIMEZONE,
            }
          : {}),
      }),
    [
      postType,
      post?.created_at,
      post?.selected_dates,
      post?.is_recurring,
      post?.recurrence_days,
      createdAt,
      selectedDates,
      matchedScheduleDayKey,
    ],
  );

  const dateText = scheduleLabel.label;

  const feedKeyDetailValues = useMemo(
    () =>
      extractV4KeyInfoValues(post?.activities?.[0]?.additional_info ?? null),
    [post?.activities],
  );

  const feedHasLocation = useMemo(() => {
    const activities = post?.activities;
    if (!activities?.length) return false;
    const carrier = getPublishedCarrierSlot0Location(activities);
    if (carrier) {
      return hasV4VisibleLocation(carrier.locationName, carrier.locationUrl);
    }
    return hasV4VisibleLocation(
      activities[0]?.location_name,
      activities[0]?.location_url,
    );
  }, [post?.activities]);

  // [OPTIMIZATION: Phase 6.2 - React] Memoize navigation handler
  // Why: Prevents function recreation on every render, stable reference for React.memo
  const goToProfile = useCallback(() => {
    if (!authorId) return;
    const slug = author?.username || authorId;
    // avoids relying on a Paths helper that may differ across files
    navigate(`/u/${slug}`);
  }, [authorId, author?.username, navigate]);

  // lazy-load FIRST activity's images
  const [images, setImages] = useState<string[] | null>(null); // null: unknown; []: none
  const imagesRef = useRef<string[] | null>(null);
  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  const isCloudinaryUrl = (u?: string | null) =>
    !!u && u.includes("res.cloudinary.com");

  const hasNonCloudinary = (arr?: string[] | null) =>
    !!arr && arr.some((u) => u && !isCloudinaryUrl(u));

  const hasAnyCloudinary = (arr?: string[] | null) =>
    !!arr && arr.some((u) => isCloudinaryUrl(u));

  const setImagesWithReason = (next: string[], reason: string) => {
    const nextHasNonCloudinary = hasNonCloudinary(next);
    const nextHasCloudinary = hasAnyCloudinary(next);
    const nextIsCloudinaryOnly = nextHasCloudinary && !nextHasNonCloudinary;

    if (nextHasNonCloudinary) {
      lockedNonCloudinaryRef.current[postId] = true;
    }

    setImages((prev) => {
      if (
        lockedNonCloudinaryRef.current[postId] === true &&
        nextIsCloudinaryOnly
      ) {
        return prev;
      }
      return next;
    });
  };

  const [imagesLoading, setImagesLoading] = useState(false);
  const [tried, setTried] = useState(false);

  // [OPTIMIZATION: Phase 3.1] Show skeleton immediately if we know post has images
  // Why: Better UX - skeleton appears instantly, not after IntersectionObserver triggers
  // [FIX] undefined = unknown (Home feed RPC omits has_images); only true/false are explicit.
  const hasImages = post?.has_images;
  const [showImageSkeleton, setShowImageSkeleton] = useState(
    hasImages === true,
  );

  // [FIX] Move useState declarations before useCallback hooks that use them
  // Why: Prevents "Cannot access before initialization" errors
  const [showInviteDrawer, setShowInviteDrawer] = useState(false);
  const [isInviteDrawerClosing, setIsInviteDrawerClosing] = useState(false);
  const dispatch = useDispatch();
  const authState = useSelector((state: RootState) => state.auth);
  const [reportDraft, setReportDraft] = useState<ReportDraft | null>(null);
  const [interestPrefsOpen, setInterestPrefsOpen] = useState(false);

  const resolvedPostInterestTags = useMemo(
    () => normalizePostInterestTags(post?.tags ?? tagsProp),
    [post?.tags, tagsProp]
  );

  const showInterestPreferences =
    isHomeInterestPrefsBackendEnabled() &&
    !!authState?.user &&
    status !== "draft" &&
    !isDraft &&
    resolvedPostInterestTags.length > 0;

  const handleRequestPostReport = useCallback(() => {
    const authLoading = authState?.loading ?? true;
    const isAuthenticated = !!authState?.user;
    if (!authLoading && !isAuthenticated) {
      dispatch(setAuthModal(true));
      return;
    }
    if (!post) {
      toast.error("Unable to report this post right now.");
      return;
    }
    setReportDraft(buildPostReportDraftFromFeedItem(post));
  }, [authState?.loading, authState?.user, dispatch, post]);

  const handleRequestInterestPreferences = useCallback(() => {
    if (!showInterestPreferences) return;
    setInterestPrefsOpen(true);
  }, [showInterestPreferences]);

  // [OPTIMIZATION: Phase 6.2 - React] Memoize navigation handler
  // Why: Prevents function recreation on every render, stable reference for React.memo
  // Do not subscribe to router location here — retained list Posts must not re-render
  // on tab pathname changes. Explicit publishedListOrigin covers Home/Profile; pathname
  // is a one-shot fallback via window (no Router subscription).
  const publishedListOriginRef = useRef<PublishedVideoListHandoffOrigin | null>(
    null,
  );
  publishedListOriginRef.current = latchPublishedListHandoffOrigin(
    publishedListOriginRef.current,
    publishedListOrigin,
    typeof window !== "undefined" ? window.location.pathname : "",
  );
  const publishedListMode = publishedListOriginRef.current;
  const registerListPlaybackCapture = useCallback(
    (
      capture: ((generation: number) => PublishedVideoPlaybackSnapshot | null) | null,
    ) => {
      feedPlaybackCaptureRef.current = capture;
    },
    [],
  );
  const viewerUserId = authState?.user?.id ?? null;
  const publishedViewerKey = publishedMediaViewerKey(viewerUserId);
  const publishedMediaEntry = getPublishedMediaCache(
    postId,
    publishedViewerKey,
  );
  const publishedMediaItems = publishedMediaEntry?.items ?? null;
  const localImageCount = images?.length ?? 0;
  const publishedImageCount =
    publishedMediaItems?.filter((i) => i.kind === "image").length ?? 0;
  /** Partial legacy cache must not steal the renderer from a richer local gallery. */
  const publishedIsPoorerPartialLegacy = Boolean(
    publishedMediaEntry &&
      publishedMediaEntry.provenance === "legacy-gallery" &&
      publishedMediaEntry.legacyScope === "partial" &&
      localImageCount > publishedImageCount,
  );
  const hasPublishedManifest = Boolean(
    publishedMediaItems &&
      publishedMediaItems.length > 0 &&
      !publishedIsPoorerPartialLegacy,
  );

  const publishedCover = hasPublishedManifest
    ? resolvePublishedMediaCover(publishedMediaItems!)
    : null;
  const shareImageUrl =
    publishedCover?.kind === "image"
      ? publishedCover.url
      : publishedCover?.kind === "video-poster"
      ? publishedCover.url
      : images && images.length > 0
      ? images[0]
      : null;

  const goToDetails = useCallback(
    (
      initialMediaKeyOrOpts?:
        | string
        | {
            initialMediaKey?: string;
            scrollToLocation?: boolean;
            scrollToComments?: boolean;
            openImmersiveFullscreen?: boolean;
          },
    ) => {
      // Don't navigate if invite drawer is closing
      if (isInviteDrawerClosing) {
        console.log("Navigation prevented: invite drawer is closing");
        return;
      }

      const opts =
        typeof initialMediaKeyOrOpts === "string"
          ? { initialMediaKey: initialMediaKeyOrOpts }
          : initialMediaKeyOrOpts ?? {};
      const initialMediaKey = opts.initialMediaKey;
      const scrollToLocation = opts.scrollToLocation === true;
      const scrollToComments = opts.scrollToComments === true;
      const openImmersiveFullscreen = opts.openImmersiveFullscreen === true;

      // Draft: go to create flow instead of detail
      const isDraftPost =
        status === "draft" || isDraft || postId.startsWith("draft-");
      if (isDraftPost) {
        navigate(`${Paths.createFinalize}?type=${type}`);
        return;
      }

      // Pass 3E/3F: capture list video playback BEFORE ownership release / tearDown.
      // Home Feed + Profile, video-only only (mixed unchanged).
      // Only advertise a handoff session when a snapshot was actually written.
      let listPlaybackOrigin: PublishedVideoListHandoffOrigin | undefined;
      let listPlaybackHandoffSessionId: number | undefined;
      if (
        publishedMediaItems &&
        isPublishedVideoOnly(publishedMediaItems) &&
        !publishedIsPoorerPartialLegacy
      ) {
        const captured = capturePublishedVideoListToDetailHandoff({
          postId,
          origin: publishedListMode,
          items: publishedMediaItems,
          initialMediaKey,
          capture: (generation) =>
            feedPlaybackCaptureRef.current?.(generation) ?? null,
        });
        if (captured?.wrote === true) {
          listPlaybackOrigin = publishedListMode;
          listPlaybackHandoffSessionId = captured.sessionId;
        }
      }

      // Stop list HLS immediately before Detail mounts.
      releaseAllPublishedListVideoOwnership();

      // Sync handoff: re-seed the same viewer cache Detail reads on mount.
      // Prefer existing rendered published items — no new network, no router media payload.
      // Legacy MediaCarousel: hand off local full gallery when published cache is empty/partial.
      if (
        publishedMediaItems &&
        publishedMediaItems.length > 0 &&
        !publishedIsPoorerPartialLegacy
      ) {
        ensurePublishedMediaCacheForDetailHandoff({
          postId,
          viewerUserId,
          items: publishedMediaItems,
          source: publishedListMode === "profile" ? "profile" : "feed",
        });
      } else if (images && images.length > 0) {
        const mediaOrder = (post as { media_order?: unknown })?.media_order;
        if (!isPublishedMediaOrder(mediaOrder)) {
          ensureLegacyGalleryHandoffFromUrls({
            postId,
            viewerUserId,
            imageUrls: images,
            source: publishedListMode === "profile" ? "profile" : "feed",
          });
        }
      }

      // Prefetch hero image so modal renders instantly (guarded for real URLs only)
      if (post?.activities?.length) {
        const { images: heroImages } = buildCarouselImages(
          post.activities,
          400,
        );
        const heroUrl = heroImages[0];
        if (
          heroUrl &&
          (heroUrl.startsWith("http://") || heroUrl.startsWith("https://"))
        ) {
          const img = new Image();
          img.src = heroUrl;
        }
      }

      const detailPath =
        type === "hangout"
          ? Paths.hangoutDetail.replace(":id", postId)
          : Paths.experienceDetail.replace(":id", postId);
      const state: PostDetailNavigateState = {
        // Read at click time so background route is current without a location subscription.
        backgroundLocation: readBrowserLocationSnapshot(),
        initialPost: post ?? undefined,
        ...(initialMediaKey ? { initialMediaKey } : {}),
        ...(scrollToLocation ? { scrollToLocation: true } : {}),
        ...(scrollToComments ? { scrollToComments: true } : {}),
        ...(openImmersiveFullscreen ? { openImmersiveFullscreen: true } : {}),
        ...(listPlaybackOrigin ? { listPlaybackOrigin } : {}),
        ...(listPlaybackHandoffSessionId != null
          ? { listPlaybackHandoffSessionId }
          : {}),
      };
      navigate(detailPath, { state });
    },
    [
      isInviteDrawerClosing,
      postId,
      type,
      status,
      isDraft,
      navigate,
      post,
      publishedMediaItems,
      publishedIsPoorerPartialLegacy,
      images,
      viewerUserId,
      publishedListMode,
    ],
  );

  // [OPTIMIZATION: Phase 6.2 - React] Memoize edit handler
  // Why: Prevents function recreation on every render, stable reference for React.memo
  const handleEdit = useCallback(async () => {
    const isDraftPost =
      status === "draft" || isDraft || postId.startsWith("draft-");
    if (isDraftPost) {
      navigate(`${Paths.createFinalize}?type=${type}`);
      return;
    }
    await runOwnerPublishedEditOpen({
      startPathname: window.location.pathname,
      navigate,
      fetchAndBuild: async () => {
        const { post, activities, mediaOrder, postMedia } =
          await getPostForEdit(postId);
        return {
          editData: buildCanonicalEditPostData(post, activities, {
            returnPath: window.location.pathname,
            mediaOrder,
            postMedia,
          }),
          href: createEditActivitiesHref(post.type),
        };
      },
    });
  }, [postId, navigate, status, isDraft, type]);

  // [OPTIMIZATION: Phase 2.2] Use activities from PostgreSQL if available
  // Why: Eliminates separate activities queries, reduces egress by 50-60%, images available immediately
  useEffect(() => {
    // Step 1: Check if activities are already in post prop (from PostgreSQL function)
    if (post?.activities && post.activities.length > 0) {
      const result = buildCarouselImages(post.activities, 400);
      if (result.images.length > 0) {
        setShowImageSkeleton(true);
        setImagesLoading(true);
        setImagesWithReason(result.images, "STEP1 post.activities");
        setShowImageSkeleton(false);
        preloadListCardImages(result.images, homeMinimal.suppress);
      } else {
        setImagesWithReason([], "NO_IMAGES");
        setShowImageSkeleton(false);
      }
      setImagesLoading(false);
      if (result.images.length > 0) return;
    }

    // Step 2: Fallback - Use has_images flag to show skeleton immediately (if available)
    if (hasImages) {
      setShowImageSkeleton(true);
      setImagesLoading(true);
    }
  }, [post?.activities, hasImages, homeMinimal.suppress]); // Only run when activities or hasImages change

  // When ProgressiveFeed's batch completes after this card already read an empty/partial cache,
  // upgrade carousel images without a second IntersectionObserver pass.
  useEffect(() => {
    return subscribeActivitiesCache(postId, () => {
      const cached = getCachedActivities(postId);
      if (cached == null) return;
      const result = buildCarouselImages(cached, 400);
      if (result.images.length === 0) return;
      const curLen = imagesRef.current?.length ?? 0;
      if (result.images.length <= curLen) return;
      setImagesWithReason(result.images, "CACHE activities batch (late)");
                    preloadListCardImages(result.images, homeMinimal.suppress);
    });
  }, [postId, homeMinimal.suppress]);

  // Step 3: Fallback - Query activities only if not in post prop (backward compatibility)
  // This handles: old cached data, legacy code paths, or posts loaded without PostgreSQL function
  // Only runs if we don't have activities from PostgreSQL
  useEffect(() => {
    if (!postObserversEnabled) return;
    // [FIX] Guard: prevent repeat attempts (effect re-runs, in-flight races)
    if (fallbackAttemptedPostIds.has(postId)) {
      return;
    }

    // [SHRINK] Feed returns first_image_url only; we may have 1 image. Still run fallback to check
    // batch cache (which has full carousel). Don't skip - cache may have more images.

    // [FIX] Skip fallback when has_images=false ONLY if we have strong evidence there are no images.
    // Home feed can return has_images=false + activities=[] incorrectly; allow fallback when activities
    // is missing/empty so we can fetch from DB. Skip only when we have activities with all empty images.
    if (post?.has_images === false) {
      const hasActivitiesWithAllEmpty =
        post.activities &&
        post.activities.length > 0 &&
        post.activities.every((a) => (a.images?.length ?? 0) === 0);
      if (hasActivitiesWithAllEmpty) {
        return;
      }
    }

    // Skip if already tried or no root element
    if (tried || !rootRef.current) {
      return;
    }

    const node = rootRef.current;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setTried(true);
          // Mark attempted BEFORE fetch to prevent repeat attempts from effect re-runs while in flight
          fallbackAttemptedPostIds.add(postId);

          (async () => {
            try {
              // Check batch-fetch cache first (ProgressiveFeed may have populated it)
              let cached = getCachedActivities(postId);
              if (cached !== null) {
                if (cached.length > 0) {
                  const result = buildCarouselImages(cached, 400);
                  if (result.images.length > 0) {
                    if (!showImageSkeleton) setImagesLoading(true);
                    setImagesWithReason(
                      result.images,
                      "CACHE activities batch",
                    );
                    setShowImageSkeleton(false);
                    preloadListCardImages(result.images, homeMinimal.suppress);
                  } else {
                    setImagesWithReason([], "NO_IMAGES");
                    setShowImageSkeleton(false);
                  }
                } else {
                  setImagesWithReason([], "NO_IMAGES");
                  setShowImageSkeleton(false);
                }
                setImagesLoading(false);
                obs.disconnect();
                return;
              }

              // Batch mode: when pending, NEVER do per-post fetch - retry cache only
              if (isActivitiesPending(postId)) {
                const MAX_RETRIES = 3;
                const RETRY_MS = 300;
                for (let r = 0; r < MAX_RETRIES; r++) {
                  await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
                  cached = getCachedActivities(postId);
                  if (cached !== null) {
                    if (cached.length > 0) {
                      const result = buildCarouselImages(cached, 400);
                      if (result.images.length > 0) {
                        if (!showImageSkeleton) setImagesLoading(true);
                        setImagesWithReason(
                          result.images,
                          "CACHE activities batch",
                        );
                        setShowImageSkeleton(false);
                        preloadListCardImages(result.images, homeMinimal.suppress);
                      } else {
                        setImagesWithReason([], "NO_IMAGES");
                        setShowImageSkeleton(false);
                      }
                    } else {
                      setImagesWithReason([], "NO_IMAGES");
                      setShowImageSkeleton(false);
                    }
                    setImagesLoading(false);
                    obs.disconnect();
                    return;
                  }
                }
                // After retries: no cache yet - use feed's first_image_url if any, else "no activities"
                const fromFeed =
                  post?.activities?.flatMap((a) => a.images ?? []) ?? [];
                if (fromFeed.length > 0) {
                  const result = buildCarouselImages(
                    fromFeed.map((img) => ({ images: [img], order_idx: 0 })),
                    400,
                  );
                  setImagesWithReason(result.images, "FEED first_image_url");
                  preloadListCardImages(result.images, homeMinimal.suppress);
                } else {
                  setImagesWithReason([], "NO_IMAGES");
                }
                setShowImageSkeleton(false);
                setImagesLoading(false);
                obs.disconnect();
                return;
              }

              // Skip RPC when we already have multiple hero URLs from the post payload (e.g. profile).
              // Feed shrink usually yields a single first_image_url — then we still RPC below.
              const fromPostActivities =
                post?.activities && post.activities.length > 0
                  ? buildCarouselImages(post.activities, 400).images
                  : [];
              if (fromPostActivities.length > 1) {
                obs.disconnect();
                return;
              }

              // In-flight dedupe: reuse existing fetch (use RPC, no REST activities?select=)
              let fetchPromise = perPostFetchInFlight.get(postId);
              if (!fetchPromise) {
                fetchPromise = (async () => {
                  const { data: rows } = await requestManager.execute(
                    `activities_rpc:${postId}`,
                    async () => {
                      const { data, error } = await supabase.rpc(
                        "get_activities_for_posts_sanitized",
                        { p_post_ids: [postId] },
                      );
                      if (error) throw error;
                      return data ?? [];
                    },
                  );
                  return (rows ?? []).map(
                    (r: {
                      post_id?: string;
                      images?: string[] | null;
                      order_idx?: number | null;
                    }) => ({
                      images: (r.images ?? []) as string[] | null,
                      order_idx:
                        typeof r.order_idx === "number" ? r.order_idx : 0,
                    }),
                  );
                })();
                perPostFetchInFlight.set(postId, fetchPromise);
              }

              const activities = await fetchPromise;
              perPostFetchInFlight.delete(postId);

              const result = buildCarouselImages(activities, 400);
              if (result.images.length > 0) {
                if (!showImageSkeleton) setImagesLoading(true);
                setImagesWithReason(result.images, "FALLBACK activities query");
                setShowImageSkeleton(false);
                preloadListCardImages(result.images, homeMinimal.suppress);
              } else {
                setImagesWithReason([], "NO_IMAGES");
                setShowImageSkeleton(false);
              }
            } finally {
              setImagesLoading(false);
              obs.disconnect();
            }
          })();
        }
      },
      // [OPTIMIZATION: Phase 5 - Image] Optimized rootMargin for better prefetching
      // Why: 150px is optimal balance - prefetches early enough without wasting bandwidth
      { root: null, rootMargin: "150px 0px", threshold: 0.01 },
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [post?.activities, postId, tried, showImageSkeleton, hasImages, homeMinimal.suppress, postObserversEnabled]); // Added hasImages to dependencies since we use it in the effect

  const isDraftPost = status === "draft" || isDraft;
  /** Synthetic id from profile Created tab — compose draft lives in localStorage only, not the server. */
  const isLocalComposeDraft = postId.startsWith("draft-");
  const displayedCaption = visibleListCaption(caption);
  const hasCardMedia =
    hasPublishedManifest ||
    Boolean(images && images.length > 0) ||
    imagesLoading ||
    showImageSkeleton;
  // [OPTIMIZATION: Phase 6.2 - React] Memoize invite handler
  // Why: Prevents function recreation on every render, stable reference
  const handleInvite = useCallback(() => {
    setShowInviteDrawer(true);
  }, []);

  const nameButton = (
    <button
      className="min-w-0 shrink truncate text-left text-xs font-medium leading-none hover:underline"
      onClick={isAnonymous ? undefined : goToProfile}
      onMouseEnter={() =>
        !isAnonymous && author?.username && prefetchProfile(author.username)
      }
      onTouchStart={() =>
        !isAnonymous && author?.username && prefetchProfile(author.username)
      }
    >
      {displayName}
    </button>
  );

  const draftBadge = isDraftPost ? (
    <span className="shrink-0 px-2 py-0.5 text-xs bg-yellow-500/20 text-yellow-600 rounded-full border border-yellow-500/30">
      Draft
    </span>
  ) : null;

  const continueEditingBlock =
    isDraftPost && isOwner ? (
      <button
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          navigate(`${Paths.createFinalize}?type=${type}`);
        }}
        className="mt-2 px-3 py-1.5 text-xs bg-yellow-500 text-black rounded-full hover:brightness-110 transition"
      >
        Continue Editing
      </button>
    ) : null;

  const mediaBlock = (
    <>
      {/* Legacy image-only shell: no published manifest yet; waits for has_images / activity URLs before MediaCarousel. Not used for published video/mixed. */}
      {!hasPublishedManifest && (imagesLoading || showImageSkeleton) && (
        <div className="mt-3.5 overflow-hidden rounded-2xl border border-[var(--border)]">
          <div
            className={`aspect-square w-full bg-[var(--text)]/5 ${mediaPlaceholderPulseClass(getAppliedIsolationMode())}`.trim()}
          />
        </div>
      )}
      {hasPublishedManifest && publishedMediaItems ? (
        <div className="mt-3.5">
          <PublishedMediaSurface
            mode={publishedListMode}
            items={publishedMediaItems}
            postId={postId}
            viewerUserId={viewerUserId}
            maxHeight="40vh"
            hostVisible={slideshowHostVisible}
            listVideoHostId={listVideoHostId}
            onOpenDetail={(mediaKeyOrOpts) => goToDetails(mediaKeyOrOpts)}
            registerFeedPlaybackCapture={registerListPlaybackCapture}
          />
        </div>
      ) : null}
      {!hasPublishedManifest &&
        !imagesLoading &&
        !showImageSkeleton &&
        images &&
        images.length > 0 && (
          <div className="mt-3.5" role="button" onClick={() => goToDetails()}>
            <MediaCarousel
              images={images}
              maxHeight="40vh"
              autoplay={false}
              hostVisible={slideshowHostVisible}
              listVideoHostId={listVideoHostId}
              framePolicy="stable-list"
              listSurface
              expectedMediaCount={
                typeof (post as { image_count?: unknown })?.image_count ===
                "number"
                  ? (post as { image_count: number }).image_count
                  : undefined
              }
            />
          </div>
        )}
    </>
  );

  const actionsBlock = (
    <div className="mt-2.5 text-[var(--text)]/85">
      <PostActions
        postId={postId}
        authorId={isAnonymous ? undefined : authorId}
        postType={type}
        caption={caption}
        postImageUrl={shareImageUrl}
        postAuthor={
          isAnonymous
            ? undefined
            : author
            ? {
                id: authorId,
                username: author.username,
                display_name: author.display_name,
                avatar_url: author.avatar_url,
                is_anonymous: false,
              }
            : undefined
        }
        post={post}
        batchedData={batchedData}
        onInvite={handleInvite}
      />
    </div>
  );

  const commentPreview = normalizeLatestCommentPreview(
    post?.latest_comment_preview,
  );
  const commentPreviewBlock = commentPreview ? (
    <div
      className="mt-2 min-w-0 border-t border-[var(--border)] pt-2"
      data-comment-preview
    >
      <PostCardCommentPreview
        authorLabel={commentPreview.author_label}
        text={commentPreview.text}
        onOpen={() => goToDetails({ scrollToComments: true })}
      />
    </div>
  ) : null;

  return (
    <article
      ref={(el) => {
        rootRef.current = el;
        postRef.current = el as HTMLDivElement | null; // [OPTIMIZATION: Phase 4 - Prefetch] Also set postRef for prefetching
      }}
      className={`w-full border-t border-[var(--border)] px-0 py-3 ${
        isDraftPost ? "opacity-60" : ""
      }`}
    >
      <div className="flex gap-3">
        {/* LEFT: avatar + Save — gap-0 pulls Save ~4px closer than gap-1; hit targets stay adjacent, not overlapping */}
        <div
          className="flex w-10 shrink-0 flex-col items-center gap-0 pt-1"
          data-post-avatar-column
        >
          <div
            role="button"
            onClick={isAnonymous ? undefined : goToProfile}
            onMouseEnter={() =>
              !isAnonymous &&
              author?.username &&
              prefetchProfile(author.username)
            }
            onTouchStart={() =>
              !isAnonymous &&
              author?.username &&
              prefetchProfile(author.username)
            }
          >
            <Avatar
              url={isAnonymous ? undefined : author?.avatar_url || undefined}
              echoPreset={isAnonymous ? undefined : author?.echo_preset}
              name={displayName}
              size={40}
              variant={isAnonymous ? "anon" : "default"}
              anonymousAvatar={isAnonymous ? anonymousAvatar : undefined}
              userId={isAnonymous ? null : author?.id || null} // [OPTIMIZATION: Phase 3.2] Pass userId for cache lookup
            />
          </div>
          <SaveButton
            postId={postId}
            size={20}
            className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center self-center"
            showCount={false}
            isSaved={post?.is_saved ?? batchedData?.saveStatuses?.get(postId)}
            post={post}
            explainerPostType={type}
          />
        </div>

        {/* RIGHT: content column — everything on one vertical rail */}
        <div className="relative min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-x-1.5 pr-8">
            {nameButton}
            {draftBadge}
            <PostFeedHeaderMeta
              scheduleKind={scheduleLabel.kind}
              scheduleLabel={dateText}
              hasLocation={feedHasLocation}
              onOpenLocation={() => goToDetails({ scrollToLocation: true })}
            />
          </div>
          {isLocalComposeDraft && (
            <p className="mt-1.5 text-[10px] leading-snug text-[var(--text)]/50">
              On this device only — not uploaded until you publish.
            </p>
          )}

          {/* Three dots menu - Edit/Delete for owner, Report for non-owner */}
          <div className="absolute right-0 top-0">
            <PostMenu
              postId={postId}
              currentAuthorId={authorId}
              isOwner={isOwner}
              onEdit={handleEdit}
              onDelete={onDelete}
              isDraft={isDraftPost}
              onRequestReport={handleRequestPostReport}
              showInterestPreferences={showInterestPreferences}
              onRequestInterestPreferences={handleRequestInterestPreferences}
              postType={postType}
              postCaption={caption}
              socialDiscoveryBoostedAt={
                post?.social_discovery_boosted_at ?? null
              }
            />
          </div>

          {feedKeyDetailValues.length > 0 ? (
            homeMinimal.keyDetailsScrollerEnabled ? (
              <PostV4KeyDetailsFeed
                values={feedKeyDetailValues}
                className="mt-1.5"
              />
            ) : (
              <PostV4KeyDetailsFlat
                values={feedKeyDetailValues}
                className="mt-1.5"
              />
            )
          ) : null}
          {mediaBlock}
          {displayedCaption ? (
            <PostCardCaption
              text={displayedCaption}
              hasMedia={hasCardMedia}
              className="mt-3.5"
              onOpen={() => goToDetails()}
            />
          ) : null}
          {continueEditingBlock}
          {commentPreviewBlock}
          {actionsBlock}
        </div>
      </div>

      {/* Invite Drawer */}
      <InviteDrawer
        isOpen={showInviteDrawer}
        onClose={() => setShowInviteDrawer(false)}
        postId={postId}
        postType={type}
        postCaption={caption || "Untitled"}
        onClosingChange={setIsInviteDrawerClosing}
      />

      <ReportModal
        open={reportDraft !== null}
        draft={reportDraft}
        onClose={() => setReportDraft(null)}
      />

      <PostInterestPreferencesHost
        open={interestPrefsOpen}
        postTags={resolvedPostInterestTags}
        onClose={() => setInterestPrefsOpen(false)}
      />
    </article>
  );
}

function feedV4KeyInfoSig(
  activities: FeedItem["activities"] | undefined,
): string {
  return extractV4KeyInfoValues(activities?.[0]?.additional_info ?? null).join(
    "\u001f",
  );
}

function feedLocationSig(
  activities: FeedItem["activities"] | undefined,
): string {
  if (!activities?.length) return "0";
  const carrier = getPublishedCarrierSlot0Location(activities);
  if (carrier) {
    return hasV4VisibleLocation(carrier.locationName, carrier.locationUrl)
      ? "1"
      : "0";
  }
  return hasV4VisibleLocation(
    activities[0]?.location_name,
    activities[0]?.location_url,
  )
    ? "1"
    : "0";
}

// [OPTIMIZATION: Phase 6.2 - React] Memoize Post component to prevent unnecessary re-renders
// Why: Post components are rendered frequently in lists, memoization reduces render overhead
export default React.memo(Post, (prevProps, nextProps) => {
  const prevSig = (prevProps.post?.activities ?? [])
    .map((a) => a?.images?.length ?? 0)
    .join(",");
  const nextSig = (nextProps.post?.activities ?? [])
    .map((a) => a?.images?.length ?? 0)
    .join(",");
  const skipRenderBecausePropsEqual =
    prevProps.postId === nextProps.postId &&
    prevProps.caption === nextProps.caption &&
    prevProps.authorId === nextProps.authorId &&
    prevProps.author?.id === nextProps.author?.id &&
    prevProps.author?.username === nextProps.author?.username &&
    prevProps.author?.display_name === nextProps.author?.display_name &&
    prevProps.author?.avatar_url === nextProps.author?.avatar_url &&
    prevProps.author?.echo_preset === nextProps.author?.echo_preset &&
    prevProps.createdAt === nextProps.createdAt &&
    prevProps.type === nextProps.type &&
    prevProps.isOwner === nextProps.isOwner &&
    prevProps.status === nextProps.status &&
    prevProps.isDraft === nextProps.isDraft &&
    prevProps.isAnonymous === nextProps.isAnonymous &&
    prevProps.anonymousName === nextProps.anonymousName &&
    prevProps.anonymousAvatar === nextProps.anonymousAvatar &&
    prevProps.post?.has_images === nextProps.post?.has_images &&
    JSON.stringify(prevProps.post?.media_order ?? null) ===
      JSON.stringify(nextProps.post?.media_order ?? null) &&
    (prevProps.post?.activities?.length ?? 0) ===
      (nextProps.post?.activities?.length ?? 0) &&
    prevSig === nextSig &&
    feedV4KeyInfoSig(prevProps.post?.activities) ===
      feedV4KeyInfoSig(nextProps.post?.activities) &&
    feedLocationSig(prevProps.post?.activities) ===
      feedLocationSig(nextProps.post?.activities) &&
    prevProps.post?.like_count === nextProps.post?.like_count &&
    prevProps.post?.effective_like_count ===
      nextProps.post?.effective_like_count &&
    prevProps.post?.save_count === nextProps.post?.save_count &&
    prevProps.post?.effective_save_count ===
      nextProps.post?.effective_save_count &&
    prevProps.post?.is_liked === nextProps.post?.is_liked &&
    prevProps.post?.is_saved === nextProps.post?.is_saved &&
    prevProps.post?.comment_count === nextProps.post?.comment_count &&
    prevProps.post?.latest_comment_preview?.id ===
      nextProps.post?.latest_comment_preview?.id &&
    prevProps.post?.latest_comment_preview?.author_label ===
      nextProps.post?.latest_comment_preview?.author_label &&
    prevProps.post?.latest_comment_preview?.text ===
      nextProps.post?.latest_comment_preview?.text &&
    prevProps.post?.follow_status === nextProps.post?.follow_status &&
    prevProps.post?.rating_enabled === nextProps.post?.rating_enabled &&
    prevProps.post?.rating_average === nextProps.post?.rating_average &&
    prevProps.post?.rating_count === nextProps.post?.rating_count &&
    prevProps.post?.effective_rating_average ===
      nextProps.post?.effective_rating_average &&
    prevProps.post?.effective_rating_count ===
      nextProps.post?.effective_rating_count &&
    prevProps.post?.viewer_rating === nextProps.post?.viewer_rating &&
    prevProps.matchedScheduleDayKey === nextProps.matchedScheduleDayKey &&
    prevProps.publishedListOrigin === nextProps.publishedListOrigin &&
    prevProps.listVideoHostId === nextProps.listVideoHostId &&
    JSON.stringify(prevProps.selectedDates) ===
      JSON.stringify(nextProps.selectedDates) &&
    JSON.stringify(prevProps.post?.tags ?? prevProps.tags ?? null) ===
      JSON.stringify(nextProps.post?.tags ?? nextProps.tags ?? null);

  if (
    DEBUG_RSVP_POST_ID &&
    (prevProps.postId === DEBUG_RSVP_POST_ID ||
      nextProps.postId === DEBUG_RSVP_POST_ID ||
      prevProps.post?.id === DEBUG_RSVP_POST_ID ||
      nextProps.post?.id === DEBUG_RSVP_POST_ID)
  ) {
    console.log("RSVP DEBUG Post memo compare", {
      prevPostId: prevProps.postId,
      nextPostId: nextProps.postId,
      prev_rsvp_capacity: prevProps.post?.rsvp_capacity,
      next_rsvp_capacity: nextProps.post?.rsvp_capacity,
      skipRenderBecausePropsEqual,
    });
  }

  return skipRenderBecausePropsEqual;
});
