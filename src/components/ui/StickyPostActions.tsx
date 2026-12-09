import { PiArrowLeft, PiChatCircleDots, PiShareFat } from "react-icons/pi";
import LikeButton from "./LikeButton";
import SaveButton from "./SaveButton";
import FollowButton from "./FollowButton";
import ShareToMessagesDrawer from "../messages/ShareToMessagesDrawer";
import { useState, useEffect } from "react";
import useAuthActionGate from "../../hooks/useAuthActionGate";
import { getCommentCount } from "../../api/services/comments";
import { isDraftPostId } from "../../lib/drafts";
import { type FeedItem } from "../../api/queries/getPublicFeed";
import { storyCreatorFromPost } from "../../lib/shareStoryCreator";
import CapacitorNotchScrim from "../CapacitorNotchScrim";
import {
  POST_DETAIL_GLASS_PILL_MAX_WIDTH_PX,
  POST_DETAIL_GLASS_PILL_WIDTH_CLASS,
} from "../../lib/postDetailGlassUi";
import { ENABLE_POST_LIKES } from "../../lib/featureFlags";
import { displayedLikeCount } from "../../lib/postEngagement";
// [OPTIMIZATION: Phase 3.4] Removed BatchLoadResult - PostgreSQL function provides all data

/** `floatingGlass`: centered frosted pill (modal / preview) — matches HomeTopBar + BottomTab tokens. */
export type StickyPostActionsBarVariant = "default" | "floatingGlass";

interface StickyPostActionsProps {
  postId: string;
  authorId?: string; // This is auth user ID, we need to convert to profile ID
  className?: string;
  /** Full-page detail uses default full-width bar; modal uses floatingGlass for consistency with home shell. */
  barVariant?: StickyPostActionsBarVariant;
  // [OPTIMIZATION: Phase 3.4] Post data with all related fields from PostgreSQL function
  post?: FeedItem;
  onClose?: () => void;
  /** Share drawer props - same shape as PostActions */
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
  /** When set (e.g. post detail modal), replaces default scroll-to-comments on comment tap. */
  onCommentClick?: () => void;
}

export default function StickyPostActions({
  postId,
  authorId,
  className = "",
  barVariant = "default",
  post,
  onClose,
  postType = "experience",
  caption,
  postImageUrl,
  postAuthor,
  onInvite: _onInvite,
  onCommentClick,
}: StickyPostActionsProps) {
  void _onInvite;
  const { ensureAuthed } = useAuthActionGate();

  const [commentCount, setCommentCount] = useState(() =>
    post && typeof post.comment_count === "number" ? post.comment_count : 0
  );
  const [authorProfileId, setAuthorProfileId] = useState<string | null>(null);
  const [showShareDrawer, setShowShareDrawer] = useState(false);

  // Convert auth user ID to profile ID
  useEffect(() => {
    const getAuthorProfileId = async () => {
      if (!authorId) return;

      try {
        // [PHASE 2.3 - OPTIMIZATION] Use getProfileIdByUserId() for conversion
        // Why: Reuses cache, RequestManager deduplicates, and caches full profile for future use
        const { getProfileIdByUserId } = await import(
          "../../api/services/follows"
        );
        const profileId = await getProfileIdByUserId(authorId);

        if (!profileId) {
          setAuthorProfileId(null);
          return;
        }

        setAuthorProfileId(profileId);
      } catch {
        setAuthorProfileId(null);
      }
    };

    getAuthorProfileId();
  }, [authorId]);

  // Load comment count: prefer canonical post.comment_count (incl. 0), else fetch; reset on postId change
  useEffect(() => {
    if (isDraftPostId(postId)) {
      setCommentCount(0);
      return;
    }
    if (typeof post?.comment_count === "number") {
      setCommentCount(post.comment_count);
      return;
    }
    setCommentCount(0);
    let cancelled = false;
    const loadCommentCount = async () => {
      try {
        const count = await getCommentCount(postId);
        if (!cancelled) setCommentCount(count);
      } catch (error) {
        console.error("Error loading comment count:", error);
      }
    };
    loadCommentCount();
    return () => {
      cancelled = true;
    };
  }, [postId, post?.comment_count]);

  const scrollToComments = () => {
    const commentsSection = document.querySelector("[data-comments-section]");
    if (commentsSection) {
      commentsSection.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleCommentClick = () => {
    if (onCommentClick) {
      onCommentClick();
      return;
    }
    scrollToComments();
  };

  const handleShareClick = () => {
    if (!ensureAuthed()) return;
    setShowShareDrawer(true);
  };

  const storyCreator = storyCreatorFromPost(post, postAuthor);

  const iconSm = barVariant === "floatingGlass" ? 18 : 20;
  const iconMd = barVariant === "floatingGlass" ? 20 : 22;
  /** Tighter in the glass pill on narrow phones. Duo/Group live in PostDetailSocialDock. */
  const actionGap = barVariant === "floatingGlass" ? "gap-3" : "gap-6";
  const sideGap = barVariant === "floatingGlass" ? "gap-0.5" : "gap-3";

  const showModalBack = barVariant === "floatingGlass" && !!onClose;
  const displaySaveCount = post?.effective_save_count ?? post?.save_count ?? 0;

  const actionsRow = (
    <div
      className={
        barVariant === "floatingGlass"
          ? "flex min-w-0 w-full items-center gap-1.5"
          : "flex min-w-0 items-center justify-between gap-2"
      }
    >
      {showModalBack ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Back"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/20 bg-neutral-950 text-white shadow-sm transition hover:bg-neutral-900 active:scale-[0.97] dark:border-black/10 dark:bg-white dark:text-neutral-950 dark:shadow-sm dark:hover:bg-neutral-100"
        >
          <PiArrowLeft className="h-[18px] w-[18px]" aria-hidden />
        </button>
      ) : null}
      <div
        className={`flex min-w-0 shrink-0 items-center ${actionGap} ${
          showModalBack ? "ml-1.5 sm:ml-2" : ""
        }`}
      >
        <button
          type="button"
          className="flex shrink-0 items-center gap-0.5 text-[var(--text)]"
          aria-label="Comment"
          onClick={handleCommentClick}
        >
          <PiChatCircleDots size={iconSm} />
          {commentCount > 0 && (
            <span className="text-[11px] font-medium tabular-nums text-[var(--text)]/90">
              {commentCount}
            </span>
          )}
        </button>
        <button
          type="button"
          className="flex shrink-0 items-center gap-0.5 text-[var(--text)]"
          aria-label="Share"
          onClick={handleShareClick}
        >
          <PiShareFat size={iconMd} />
          {(post?.share_count ?? 0) > 0 && (
            <span className="text-[11px] font-medium tabular-nums text-[var(--text)]/90">
              {post?.share_count ?? 0}
            </span>
          )}
        </button>
        {ENABLE_POST_LIKES ? (
          <LikeButton
            postId={postId}
            size={iconMd}
            compactCount={barVariant === "floatingGlass"}
            isLiked={post?.is_liked}
            likeCount={displayedLikeCount({
              type: post?.type,
              like_count: post?.like_count,
              effective_like_count: post?.effective_like_count,
            }) ?? undefined}
            showCount={true}
            post={post}
          />
        ) : null}
        <SaveButton
          postId={postId}
          size={iconMd}
          compactCount={barVariant === "floatingGlass"}
          isSaved={post?.is_saved}
          saveCount={displaySaveCount}
          showCount={true}
          post={post}
          explainerPostType={postType}
        />
      </div>

      <div
        className={`flex shrink-0 items-center ${sideGap} ${
          barVariant === "floatingGlass" ? "ml-auto" : ""
        }`}
      >
        {authorProfileId && (
          <div
            className={`flex h-6 max-w-[118px] items-center justify-center sm:h-6 ${
              barVariant === "floatingGlass"
                ? "min-w-0 shrink"
                : "min-w-[84px] sm:min-w-[88px]"
            }`}
          >
            <FollowButton
              targetId={authorProfileId}
              followStatus={post?.follow_status}
            />
          </div>
        )}
        {onClose && !showModalBack ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-xl leading-none text-[var(--text)] hover:text-[var(--text)]/80"
          >
            ×
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      {barVariant === "floatingGlass" ? (
        <>
          <CapacitorNotchScrim />
          <div
            className="pointer-events-none fixed left-0 right-0 top-0 z-[39]"
            style={{
              top: 0,
              height: "calc(66px + var(--safe-area-top-layout))",
              width: "100%",
              background: "var(--gradient-from-top)",
            }}
            aria-hidden
          />
          <div
            className={`fixed left-0 right-0 top-0 z-40 flex flex-col items-center pointer-events-none ${className}`}
            style={{
              paddingTop: "calc(6px + var(--safe-area-top-layout))",
            }}
          >
            <div
              className={`pointer-events-auto min-w-0 ${POST_DETAIL_GLASS_PILL_WIDTH_CLASS}`}
              style={{ maxWidth: POST_DETAIL_GLASS_PILL_MAX_WIDTH_PX }}
            >
              <div
                className={[
                  "bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur)]",
                  "border border-[var(--bottom-tab-border)]",
                  "rounded-full shadow-sm",
                ].join(" ")}
              >
                <div className="py-1 pl-1 pr-2 sm:py-1.5 sm:pl-1.5 sm:pr-2.5">
                  {actionsRow}
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div
          className={`fixed top-0 left-0 right-0 z-40 bg-gradient-to-b from-[var(--bg)] via-[var(--bg)]/95 to-transparent backdrop-blur-sm border-b border-[var(--border)]/50 safe-area-inset-top ${className}`}
        >
          <div className="w-full py-3 px-6 pr-3">{actionsRow}</div>
        </div>
      )}

      <ShareToMessagesDrawer
        open={showShareDrawer}
        onClose={() => setShowShareDrawer(false)}
        postId={postId}
        postType={postType}
        caption={caption ?? null}
        postImageUrl={postImageUrl}
        creatorName={storyCreator.creatorName ?? undefined}
        creatorHandle={storyCreator.creatorHandle ?? undefined}
        creatorAvatarUrl={storyCreator.creatorAvatarUrl ?? undefined}
        selectedDates={post?.selected_dates}
        isRecurring={post?.is_recurring}
        recurrenceDays={post?.recurrence_days}
      />
    </>
  );
}
