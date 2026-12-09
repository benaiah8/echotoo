import { PiChatCircleDots, PiShareFat } from "react-icons/pi";
import LikeButton from "./LikeButton";
import PostRatingChip from "./PostRatingChip";
import PostRatingModal from "./PostRatingModal";
import SocialActionCluster from "../social/SocialActionCluster";
import ShareToMessagesDrawer from "../messages/ShareToMessagesDrawer";
import { useNavigate } from "react-router-dom";
import { Paths } from "../../router/Paths";
import { useState, useEffect, useRef } from "react";
import { getCommentCount } from "../../api/services/comments";
import { type BatchLoadResult } from "../../types/legacy";
import { type FeedItem } from "../../api/queries/getPublicFeed";
import { storyCreatorFromPost } from "../../lib/shareStoryCreator";
import useAuthActionGate from "../../hooks/useAuthActionGate";
import { ENABLE_POST_LIKES } from "../../lib/featureFlags";
import {
  displayedLikeCount,
  displayedRatingAverage,
  displayedRatingCount,
} from "../../lib/postEngagement";
import { formatFeedEngageCount } from "../../lib/formatFeedEngageCount";
import { readBrowserLocationSnapshot } from "../../lib/postDetailNavigationState";
import {
  canOfferGroupUp,
  canOfferOpenPlan,
  canOfferPairUp,
} from "../../lib/pairUpEligibility";

/**
 * Engagement icon art — modest bump from 20px.
 * ≥360: 22px · ≤359: 20px. Fixed per viewport; never per-post / count-driven.
 */
const FEED_ENGAGE_ICON_PX = 22;

const feedEngageSvgClass =
  "shrink-0 [&_svg]:h-[22px] [&_svg]:w-[22px] max-[359px]:[&_svg]:h-5 max-[359px]:[&_svg]:w-5";

/** Tight icon→count spacing; keep min-h-9 hit targets. */
const feedEngageControlClass = [
  "flex min-h-9 shrink-0 items-center gap-0.5 self-center",
  feedEngageSvgClass,
].join(" ");

const feedEngageCountClass =
  "text-xs font-medium tabular-nums leading-none text-[var(--text)]/80";

interface PostActionsProps {
  postId: string;
  authorId?: string;
  className?: string;
  postType?: "experience" | "hangout";
  caption?: string | null;
  postImageUrl?: string | null;
  postAuthor?: {
    id: string;
    username?: string | null;
    display_name?: string | null;
    avatar_url?: string | null;
    is_anonymous?: boolean;
  };
  onInvite?: () => void;
  post?: FeedItem;
  batchedData?: BatchLoadResult | null;
}

/**
 * Home Feed engagement row.
 * Order: Like → Comment → Rating? → Share | Duo → Group
 * Save lives under the avatar in Post.tsx.
 */
export default function PostActions({
  postId,
  authorId: _authorId,
  className = "",
  postType,
  caption,
  postImageUrl,
  postAuthor,
  onInvite: _onInvite,
  post,
  batchedData,
}: PostActionsProps) {
  void _authorId;
  void _onInvite;
  const navigate = useNavigate();
  const initialCanonicalComments =
    post && typeof post.comment_count === "number" ? post.comment_count : 0;
  const [commentCount, setCommentCount] = useState<number>(
    initialCanonicalComments
  );
  const [showShareDrawer, setShowShareDrawer] = useState(false);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const { ensureAuthed } = useAuthActionGate();
  const commentButtonRef = useRef<HTMLButtonElement>(null);
  const hasLoadedCommentCountRef = useRef(false);

  useEffect(() => {
    hasLoadedCommentCountRef.current = false;
  }, [postId]);

  useEffect(() => {
    if (typeof post?.comment_count === "number") {
      setCommentCount(post.comment_count);
      hasLoadedCommentCountRef.current = true;
    }
  }, [post?.comment_count]);

  useEffect(() => {
    if (typeof post?.comment_count === "number") return;
    setCommentCount(0);
  }, [postId, post?.comment_count]);

  useEffect(() => {
    if (
      typeof post?.comment_count === "number" ||
      hasLoadedCommentCountRef.current ||
      !commentButtonRef.current
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !hasLoadedCommentCountRef.current) {
          hasLoadedCommentCountRef.current = true;
          void (async () => {
            try {
              const count = await getCommentCount(postId);
              setCommentCount(count);
            } catch (error) {
              console.error("Error loading comment count:", error);
            }
          })();
          observer.disconnect();
        }
      },
      { rootMargin: "100px" }
    );

    observer.observe(commentButtonRef.current);

    return () => {
      observer.disconnect();
    };
  }, [postId, post?.comment_count]);

  const storyCreator = storyCreatorFromPost(post, postAuthor);

  const ratingEnabled = post?.rating_enabled === true;
  const displayLikeCount = displayedLikeCount({
    type: post?.type,
    like_count: post?.like_count,
    effective_like_count: post?.effective_like_count,
  });
  const displayRatingAverage = displayedRatingAverage(post);
  const displayRatingCount = displayedRatingCount(post);
  const pairUpEligible = canOfferPairUp({
    postId,
    postType,
    isRecurring: post?.is_recurring ?? null,
    selectedDates: post?.selected_dates ?? null,
    recurrenceDays: post?.recurrence_days ?? null,
    status: post?.status ?? null,
    visibility: post?.visibility ?? null,
    authorIsPrivate: post?.author?.is_private ?? null,
  });
  const openPlanEligible = canOfferOpenPlan({
    postId,
    postType,
    status: post?.status ?? null,
    visibility: post?.visibility ?? null,
    authorIsPrivate: post?.author?.is_private ?? null,
  });
  const groupUpEligible = canOfferGroupUp({
    postId,
    postType,
    isRecurring: post?.is_recurring ?? null,
    selectedDates: post?.selected_dates ?? null,
    recurrenceDays: post?.recurrence_days ?? null,
    status: post?.status ?? null,
    visibility: post?.visibility ?? null,
    authorIsPrivate: post?.author?.is_private ?? null,
  });
  const groupUpSourceCaption =
    post?.caption?.trim() || caption?.trim() || null;
  const groupUpSourceSchedule =
    postType === "hangout" || postType === "experience"
      ? {
          postType,
          isRecurring: post?.is_recurring ?? null,
          selectedDates: post?.selected_dates ?? null,
          recurrenceDays: post?.recurrence_days ?? null,
        }
      : null;

  const handleCommentClick = () => {
    const detailType = window.location.pathname.includes("/hangout")
      ? "hangout"
      : "experience";
    navigate(
      `${Paths[
        detailType === "hangout" ? "hangoutDetail" : "experienceDetail"
      ].replace(":id", postId)}`,
      {
        state: {
          // Click-time snapshot — avoids location-subscription re-renders on tab changes.
          backgroundLocation: readBrowserLocationSnapshot(),
          initialPost: post ?? undefined,
          scrollToComments: true,
        },
      }
    );
  };

  const handleShareClick = () => {
    if (!ensureAuthed()) return;
    setShowShareDrawer(true);
  };

  const showSocial = pairUpEligible || openPlanEligible || groupUpEligible;

  const shareCount = post?.share_count ?? 0;

  return (
    <div
      className={`min-w-0 ${className}`}
      data-post-actions-layout
      data-post-actions-row="single"
    >
      {/*
        Two columns: engage (minmax 0,1fr) + social (auto).
        Engage packs left (Like→Share); leftover space sits before Duo/Group.
        Leading may clip under extreme counts; Share stays shrink-0 outside clip.
      */}
      <div
        className={[
          "grid min-w-0 items-center",
          showSocial
            ? "grid-cols-[minmax(0,1fr)_auto] gap-x-1.5 max-[360px]:gap-x-1"
            : "grid-cols-1",
        ].join(" ")}
        data-post-actions-regions
      >
        <div
          className="flex min-h-9 min-w-0 items-center justify-start gap-2 max-[360px]:gap-1 sm:gap-2.5"
          data-post-actions-engage
        >
          <div
            className="flex min-h-9 min-w-0 shrink items-center justify-start gap-2 overflow-x-clip max-[360px]:gap-1 sm:gap-2.5"
            data-post-actions-engage-leading
          >
            {ENABLE_POST_LIKES ? (
              <LikeButton
                postId={postId}
                size={FEED_ENGAGE_ICON_PX}
                className={`min-h-9 !gap-0.5 shrink-0 self-center ${feedEngageSvgClass}`}
                isLiked={
                  post?.is_liked ?? batchedData?.likeStatuses?.get(postId)
                }
                likeCount={displayLikeCount ?? undefined}
                showCount={true}
                compactCount
                post={post}
              />
            ) : null}
            <button
              ref={commentButtonRef}
              type="button"
              className={feedEngageControlClass}
              aria-label="Comment"
              onClick={handleCommentClick}
            >
              <PiChatCircleDots
                size={FEED_ENGAGE_ICON_PX}
                className="shrink-0"
              />
              {commentCount > 0 ? (
                <span className={feedEngageCountClass}>
                  {formatFeedEngageCount(commentCount)}
                </span>
              ) : null}
            </button>
            {ratingEnabled ? (
              <div
                className={`flex min-h-9 shrink-0 items-center self-center ${feedEngageSvgClass}`}
              >
                <PostRatingChip
                  variant="compact"
                  className="!min-h-0 !gap-0.5 px-0.5 [&_svg]:!h-[22px] [&_svg]:!w-[22px] max-[359px]:[&_svg]:!h-5 max-[359px]:[&_svg]:!w-5 [&_span]:text-xs [&_span]:tabular-nums"
                  ratingEnabled={post?.rating_enabled}
                  ratingAverage={displayRatingAverage}
                  ratingCount={displayRatingCount}
                  viewerRating={post?.viewer_rating ?? null}
                  onClick={() => {
                    if (!ensureAuthed()) return;
                    setShowRatingModal(true);
                  }}
                />
              </div>
            ) : null}
          </div>
          <button
            type="button"
            className={feedEngageControlClass}
            aria-label="Share"
            data-post-actions-share
            onClick={handleShareClick}
          >
            <PiShareFat size={FEED_ENGAGE_ICON_PX} className="shrink-0" />
            {shareCount > 0 ? (
              <span className={feedEngageCountClass}>
                {formatFeedEngageCount(shareCount)}
              </span>
            ) : null}
          </button>
        </div>

        {showSocial ? (
          <div
            className="flex min-h-9 shrink-0 items-center justify-end justify-self-end overflow-visible"
            data-post-actions-social
          >
            <SocialActionCluster
              postId={postId}
              postType={postType}
              post={post}
              sourceCaption={groupUpSourceCaption}
              sourceSchedule={groupUpSourceSchedule}
              variant="feed"
            />
          </div>
        ) : null}
      </div>

      <ShareToMessagesDrawer
        open={showShareDrawer}
        onClose={() => setShowShareDrawer(false)}
        postId={postId}
        postType={postType || "experience"}
        caption={caption ?? null}
        postImageUrl={postImageUrl}
        creatorName={storyCreator.creatorName ?? undefined}
        creatorHandle={storyCreator.creatorHandle ?? undefined}
        creatorAvatarUrl={storyCreator.creatorAvatarUrl ?? undefined}
        selectedDates={post?.selected_dates}
        isRecurring={post?.is_recurring}
        recurrenceDays={post?.recurrence_days}
      />

      <PostRatingModal
        open={showRatingModal}
        onClose={() => setShowRatingModal(false)}
        postId={postId}
        ratingAverage={displayRatingAverage}
        ratingCount={displayRatingCount}
        viewerRating={post?.viewer_rating ?? null}
      />
    </div>
  );
}
