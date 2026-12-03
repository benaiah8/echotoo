/**
 * Discover feed placeholder. Matches the live person row + opportunity box:
 * centered 4:5 portrait, compact meta (type/date/See Post), caption, and
 * top-right Heart/Comment. Initial load applies the feed column gutter so
 * margins match PeopleFeedList; pagination relies on the list inner pad.
 */
import { PiChatCircleBold, PiHeartBold } from "react-icons/pi";
import {
  PEOPLE_DISCOVER_FEED_ROW_DIVIDER_HIDE_CLASS,
  PEOPLE_DISCOVER_FEED_ROW_STYLE,
  PEOPLE_DISCOVER_MEDIA_INSET_BORDER,
  PEOPLE_FEED_MEDIA_RADIUS,
  PEOPLE_PERSONAL_NOTE_ACCENT_CLASS,
  peopleFeedCssVars,
} from "../../lib/people/peopleFeedLayout";
import PeopleDiscoverFeedRowDivider from "./PeopleDiscoverFeedRowDivider";
import "./PeopleDiscoverFeedSkeleton.css";

export type PeopleDiscoverFeedSkeletonVariant = "initial" | "pagination";

/**
 * Default: two person-row placeholders (initial + standalone pagination).
 * Combined RPC pagination passes `rows={1}` so Events+Plans footers total two.
 */
function rowCount(
  _variant: PeopleDiscoverFeedSkeletonVariant,
  rows?: number
): number {
  if (typeof rows === "number" && Number.isFinite(rows) && rows > 0) {
    return Math.floor(rows);
  }
  return 2;
}

const PULSE =
  "bg-[var(--text)]/10 animate-pulse motion-reduce:animate-none";

/** Idle Discover action chrome — matches live size-44 heart/comment idle. */
const ACTION_CIRCLE = [
  "inline-flex h-11 w-11 items-center justify-center rounded-full",
  "bg-[var(--text)]/10 text-[var(--text)]/90",
  "app-dark:bg-white/14 app-dark:text-white/90",
  "opacity-45",
].join(" ");

/** Compact See Post geometry — matches PeopleDiscoverOpportunityBox. */
const SEE_POST_PULSE =
  "h-5 w-[4.75rem] max-w-full shrink-0 rounded-md";

function Pulse({
  className,
  shimmer = false,
}: {
  className: string;
  shimmer?: boolean;
}) {
  return (
    <div
      className={[
        shimmer ? "people-discover-feed-shimmer" : PULSE,
        className,
      ].join(" ")}
      aria-hidden
    />
  );
}

function SkeletonRow() {
  return (
    <article
      className="relative w-full"
      style={PEOPLE_DISCOVER_FEED_ROW_STYLE}
      data-people-feed-row="true"
      data-people-discover-feed-skeleton-row="true"
      aria-hidden
    >
      <PeopleDiscoverFeedRowDivider />
      <div
        className="flex w-full justify-center"
        data-people-discover-skeleton-portrait-wrap="true"
      >
        <div
          className="people-discover-feed-shimmer relative w-full overflow-hidden"
          style={{
            width: "min(100%, var(--people-discover-photo-max-w, 26rem))",
            aspectRatio: "var(--people-discover-photo-aspect, 4 / 5)",
            borderRadius: PEOPLE_FEED_MEDIA_RADIUS,
            boxShadow: PEOPLE_DISCOVER_MEDIA_INSET_BORDER,
          }}
          data-people-discover-skeleton-portrait="true"
        />
      </div>

      <div
        className="mt-3 flex min-w-0 flex-col gap-2"
        data-people-discover-skeleton-opp-stack="true"
      >
        <div
          className="flex min-w-0 items-start gap-1.5 rounded-xl border border-[var(--border)]/70 bg-[var(--surface)]/40 py-2.5 pl-3 pr-2"
          data-people-discover-skeleton-opp="true"
          data-people-discover-opp-pad="px-3"
        >
          <div className="min-w-0 flex-1 overflow-hidden">
            <div
              className="flex min-w-0 flex-wrap items-center gap-1.5"
              data-people-discover-skeleton-meta="true"
            >
              <Pulse className="h-5 w-14 shrink-0 rounded-md" />
              <Pulse className="h-5 w-16 min-w-0 max-w-full rounded-md" />
              <div data-people-discover-skeleton-see-post="true">
                <Pulse className={SEE_POST_PULSE} />
              </div>
            </div>
            <div
              className="mt-1.5 flex flex-col gap-1.5"
              data-people-discover-skeleton-caption="true"
              data-people-discover-skeleton-caption-lines="3"
            >
              <Pulse className="h-3 w-[94%] max-w-full rounded-md" />
              <Pulse className="h-3 w-[88%] max-w-full rounded-md" />
              <Pulse className="h-3 w-[62%] max-w-full rounded-md" />
            </div>
            <div
              className={`${PEOPLE_PERSONAL_NOTE_ACCENT_CLASS} flex flex-col gap-1.5`}
              data-people-discover-skeleton-note="true"
              data-people-personal-note-accent="true"
              aria-hidden
            >
              <Pulse className="h-3 w-[78%] max-w-full rounded-md" />
              <Pulse className="h-3 w-[52%] max-w-full rounded-md" />
            </div>
          </div>

          <div
            className="pointer-events-none flex w-11 shrink-0 flex-col items-center gap-2 self-start pt-0.5"
            data-people-discover-skeleton-actions="true"
            data-people-discover-opp-actions-align="top-right"
          >
            <button
              type="button"
              disabled
              tabIndex={-1}
              className={ACTION_CIRCLE}
              data-people-discover-skeleton-heart="true"
              aria-hidden
            >
              <PiHeartBold className="h-6 w-6" aria-hidden />
            </button>
            <button
              type="button"
              disabled
              tabIndex={-1}
              className={ACTION_CIRCLE}
              data-people-discover-skeleton-comment="true"
              aria-hidden
            >
              <PiChatCircleBold className="h-6 w-6" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function PeopleDiscoverFeedSkeleton({
  variant = "initial",
  /**
   * Phase 3D — when true, skip the feed column gutter/max-width shell.
   * Use inside Combined/Today/PeopleFeedList columns that already apply gutters
   * so initial placeholders match pagination / live card width.
   */
  embeddedInFeedColumn = false,
  /** Override placeholder row count (Combined RPC pagination uses 1). */
  rows,
}: {
  variant?: PeopleDiscoverFeedSkeletonVariant;
  embeddedInFeedColumn?: boolean;
  rows?: number;
}) {
  const count = rowCount(variant, rows);
  /**
   * Standalone initial (out-of-list chrome) applies the feed column shell.
   * Pagination and embedded initial stay full width of the parent column.
   */
  const useFeedColumnShell = variant === "initial" && !embeddedInFeedColumn;
  const columnShell = useFeedColumnShell
    ? {
        ...peopleFeedCssVars(),
        maxWidth: "var(--people-feed-max-w, 640px)",
        paddingLeft: "var(--people-feed-gutter, var(--gutter))",
        paddingRight: "var(--people-feed-gutter, var(--gutter))",
      }
    : undefined;

  return (
    <div
      className={
        useFeedColumnShell
          ? `mx-auto w-full min-w-0 ${PEOPLE_DISCOVER_FEED_ROW_DIVIDER_HIDE_CLASS}`
          : "w-full min-w-0"
      }
      style={columnShell}
      data-people-discover-feed-skeleton="true"
      data-people-discover-feed-skeleton-variant={variant}
      data-people-discover-feed-skeleton-count={String(count)}
      data-people-discover-feed-skeleton-column={
        useFeedColumnShell ? "feed" : "list-inner"
      }
      data-people-discover-feed-skeleton-embedded={
        embeddedInFeedColumn ? "true" : undefined
      }
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label="Loading"
    >
      {Array.from({ length: count }, (_, index) => (
        <SkeletonRow key={index} />
      ))}
    </div>
  );
}
