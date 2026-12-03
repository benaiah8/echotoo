/**
 * Group Up vertical card — one rounded shell with creator, group identity,
 * source context, and actions. Presentation only. Parent owns handlers.
 */
import { useEffect, useState } from "react";
import { PiArrowSquareOutBold } from "react-icons/pi";
import type { PostScheduleLabelKind } from "../../lib/postScheduleLabel";
import { peopleSchedulePillClass } from "../../lib/postScheduleLabelStyles";
import { postTypeCompactLabel } from "../../lib/postTypeLabels";
import { resolveGroupUpCreatorFace } from "../../lib/people/groupUpCreatorFace";
import {
  PEOPLE_FEED_CAPTION_TEXT_CLASS,
  PEOPLE_PERSONAL_NOTE_ACCENT_CLASS,
} from "../../lib/people/peopleFeedLayout";
import PeopleFeedActionRail, {
  type PeopleFeedHeartState,
} from "./PeopleFeedActionRail";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

/** Vertical gap between consecutive Group Up cards (no hairline dividers). */
export const PEOPLE_GROUP_UP_CARD_GAP_CLASS = "mb-3 last:mb-0";

const TEXT_CLAMP_6 =
  "m-0 min-w-0 overflow-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] line-clamp-6";

const DESCRIPTION_TEXT =
  "text-[13px] leading-snug text-[var(--text)]/75";

const DATE_PILL_BASE =
  "inline-flex h-5 min-w-0 max-w-full items-center truncate rounded-md px-1.5 text-[10px] font-semibold leading-none tracking-tight";

function schedulePillClass(kind: PostScheduleLabelKind | null): string {
  return peopleSchedulePillClass(kind, DATE_PILL_BASE);
}

const TYPE_LABEL_CLASS =
  "inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 text-[10px] font-semibold leading-none tracking-tight";

function typeLabelClass(type: "hangout" | "experience"): string {
  return type === "hangout"
    ? [
        TYPE_LABEL_CLASS,
        "border-emerald-600/18 bg-emerald-500/[0.07] text-emerald-900/85",
        "app-dark:border-emerald-400/22 app-dark:bg-emerald-400/[0.08] app-dark:text-emerald-200/80",
      ].join(" ")
    : [
        TYPE_LABEL_CLASS,
        "border-orange-600/18 bg-orange-500/[0.07] text-orange-900/85",
        "app-dark:border-orange-400/22 app-dark:bg-orange-400/[0.08] app-dark:text-orange-200/80",
      ].join(" ");
}

const SEE_POST_CLASS = [
  "inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-md border",
  "border-[var(--text)]/15 bg-[color-mix(in_oklab,var(--surface)_72%,transparent)]",
  "px-1.5 text-[10px] font-semibold leading-none tracking-tight text-[var(--text)]/70",
  "touch-manipulation",
].join(" ");

const YOURS_PILL_CLASS = [
  "inline-flex h-5 shrink-0 items-center rounded-md border px-1.5",
  "text-[10px] font-semibold leading-none tracking-tight",
  "border-[var(--brand-glass-border)] bg-[var(--brand-glass-bg)] text-[var(--brand-glass-text)]",
].join(" ");

const OUTER_CARD_CLASS = [
  "flex min-w-0 flex-col rounded-xl border",
  "border-[var(--border)]/70 bg-[var(--surface)]/40 py-2.5 pl-3 pr-2",
].join(" ");

function GroupUpCreatorFace({
  avatarUrl,
  echoPreset,
  userId,
}: {
  avatarUrl: string | null;
  echoPreset: string | null;
  userId: string | null;
}) {
  const [photoFailed, setPhotoFailed] = useState(false);
  useEffect(() => {
    setPhotoFailed(false);
  }, [avatarUrl]);
  const face = resolveGroupUpCreatorFace({
    avatarUrl,
    echoPreset,
    userId,
    photoFailed,
  });

  return (
    <span
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--surface)] ring-1 ring-[var(--border)]/40"
      style={{ width: 44, height: 44 }}
      data-people-group-up-creator-face="true"
      data-people-group-up-creator-face-kind={face.kind}
      data-people-group-up-creator-face-size="44"
    >
      {face.src ? (
        <img
          src={face.src}
          alt=""
          draggable={false}
          decoding="async"
          className={
            face.kind === "echo"
              ? "pointer-events-none h-[78%] w-[78%] object-contain"
              : "pointer-events-none h-full w-full object-cover"
          }
          onError={() => {
            if (face.kind === "photo") setPhotoFailed(true);
          }}
        />
      ) : null}
    </span>
  );
}

export type PeopleGroupUpFeedCardProps = {
  opportunityId: string;
  isCurrent: boolean;
  /** Creator display name or username when authorized; null when unknown. */
  creatorName: string | null;
  creatorAvatarUrl: string | null;
  creatorEchoPreset?: string | null;
  creatorUserId: string | null;
  onOpenCreatorProfile?: (() => void) | null;
  groupTitle: string | null;
  groupDescription: string | null;
  sourceCaption: string | null;
  postType: "hangout" | "experience" | null;
  scheduleLabel: string | null;
  scheduleLabelKind?: PostScheduleLabelKind | null;
  onSeePost?: (() => void) | null;
  /** Accurate owner indicator only (viewer_state === owner). */
  showYoursBadge?: boolean;
  isUnseen?: boolean;
  heartLabel: string;
  heartState: PeopleFeedHeartState;
  onHeart: () => void;
  messageLabel?: string | null;
  messageBusy?: boolean;
  messageDisabled?: boolean;
  onMessage?: (() => void) | null;
};

export default function PeopleGroupUpFeedCard({
  opportunityId,
  isCurrent,
  creatorName,
  creatorAvatarUrl,
  creatorEchoPreset = null,
  creatorUserId,
  onOpenCreatorProfile = null,
  groupTitle,
  groupDescription,
  sourceCaption,
  postType,
  scheduleLabel,
  scheduleLabelKind = null,
  onSeePost = null,
  showYoursBadge = false,
  isUnseen = false,
  heartLabel,
  heartState,
  onHeart,
  messageLabel = null,
  messageBusy = false,
  messageDisabled = false,
  onMessage = null,
}: PeopleGroupUpFeedCardProps) {
  const nameText = creatorName?.trim() || null;
  const titleText = groupTitle?.trim() || null;
  const descriptionText = groupDescription?.trim() || null;
  const captionText = sourceCaption?.trim() || null;
  const dateText = scheduleLabel?.trim() || null;
  const typeLabel = postType ? postTypeCompactLabel(postType) : null;
  const avatarName = nameText || peopleUiCopy.groupUpIncomingSomeone;
  const canOpenProfile =
    typeof onOpenCreatorProfile === "function" && Boolean(creatorUserId);
  const seePost = typeof onSeePost === "function" ? onSeePost : null;
  const captionShell = [
    PEOPLE_PERSONAL_NOTE_ACCENT_CLASS,
    "w-full min-w-0 text-left",
    PEOPLE_FEED_CAPTION_TEXT_CLASS,
  ].join(" ");
  const face = (
    <GroupUpCreatorFace
      avatarUrl={creatorAvatarUrl}
      echoPreset={creatorEchoPreset}
      userId={creatorUserId}
    />
  );

  return (
    <article
      className={`w-full ${PEOPLE_GROUP_UP_CARD_GAP_CLASS}`}
      data-people-group-up-feed-card="true"
      data-people-feed-opportunity={opportunityId}
      data-people-feed-current={isCurrent ? "true" : "false"}
      data-people-group-up-unseen={isUnseen ? "true" : "false"}
      data-people-group-up-yours={showYoursBadge ? "true" : "false"}
      data-people-group-up-list-gap="12"
    >
      <div
        className={OUTER_CARD_CLASS}
        data-people-group-up-card="true"
        data-people-group-up-info-card="true"
        data-people-discover-opp-pad="px-3"
      >
        <div className="flex min-w-0 items-start gap-1.5">
        <div className="min-w-0 flex-1 overflow-hidden">
          <div
            className="flex min-w-0 items-center gap-2.5"
            data-people-group-up-creator="true"
          >
            {canOpenProfile ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenCreatorProfile?.();
                }}
                className="shrink-0 rounded-full touch-manipulation"
                aria-label={avatarName}
                data-people-group-up-creator-avatar-btn="true"
              >
                {face}
              </button>
            ) : (
              <div
                className="shrink-0"
                data-people-group-up-creator-avatar="true"
                aria-hidden={!nameText}
              >
                {face}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p
                className="truncate text-[13px] font-semibold leading-snug text-[var(--text)]/90"
                data-people-group-up-creator-name="true"
              >
                {nameText || peopleUiCopy.groupUpIncomingSomeone}
              </p>
            </div>
            {showYoursBadge ? (
              <span
                className={YOURS_PILL_CLASS}
                data-people-group-up-yours-badge="true"
              >
                {peopleUiCopy.groupUpBrowseTabYours}
              </span>
            ) : null}
          </div>

          {titleText ? (
            <h3
              className="mt-2.5 min-w-0 whitespace-pre-wrap break-words text-[15px] font-semibold leading-snug text-[var(--text)] [overflow-wrap:anywhere]"
              data-people-group-up-title="true"
            >
              {titleText}
            </h3>
          ) : null}

          {descriptionText ? (
            <div className="mt-1" data-people-group-up-description="true">
              <p
                className={`${DESCRIPTION_TEXT} ${TEXT_CLAMP_6}`}
                data-people-group-up-description-text="true"
              >
                {descriptionText}
              </p>
            </div>
          ) : null}

          {(typeLabel && postType) || dateText || seePost ? (
            <div
              className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5"
              data-people-group-up-meta="true"
            >
              {postType && typeLabel ? (
                <span
                  className={typeLabelClass(postType)}
                  data-people-group-up-type="true"
                  data-people-group-up-type-kind={postType}
                >
                  {typeLabel}
                </span>
              ) : null}
              {dateText ? (
                <span
                  className={schedulePillClass(scheduleLabelKind)}
                  data-people-group-up-date="true"
                >
                  {dateText}
                </span>
              ) : null}
              {seePost ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    seePost();
                  }}
                  className={SEE_POST_CLASS}
                  aria-label={peopleUiCopy.deckSeePost}
                  data-people-group-up-see-post="true"
                  data-people-discover-see-post="true"
                >
                  <PiArrowSquareOutBold
                    className="h-3 w-3 shrink-0"
                    aria-hidden
                  />
                  <span className="truncate">{peopleUiCopy.deckSeePost}</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div
          className="pointer-events-auto flex w-11 shrink-0 flex-col items-center gap-2 self-start pt-0.5 [&_[data-people-feed-action-rail]]:!self-start [&_[data-people-feed-action-rail]]:!justify-start [&_[data-people-feed-action-rail]]:!pb-0"
          data-people-group-up-actions="true"
          data-people-discover-opp-actions-align="top-right"
        >
          <PeopleFeedActionRail
            heartLabel={heartLabel}
            heartState={heartState}
            onHeart={onHeart}
            messageLabel={messageLabel}
            messageBusy={messageBusy}
            messageDisabled={messageDisabled}
            onMessage={onMessage}
            discoverNeutralChrome
          />
        </div>
        </div>

        {captionText ? (
          seePost ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                seePost();
              }}
              className={captionShell}
              data-people-group-up-caption="true"
              data-people-group-up-caption-lines="6"
              data-people-group-up-caption-width="full"
              data-people-group-up-caption-action="see-post"
              data-people-group-up-source-caption-accent="true"
            >
              <span
                className={TEXT_CLAMP_6}
                data-people-group-up-caption-text="true"
              >
                {captionText}
              </span>
            </button>
          ) : (
            <div
              className={captionShell}
              data-people-group-up-caption="true"
              data-people-group-up-caption-lines="6"
              data-people-group-up-caption-width="full"
              data-people-group-up-source-caption-accent="true"
            >
              <span
                className={TEXT_CLAMP_6}
                data-people-group-up-caption-text="true"
              >
                {captionText}
              </span>
            </div>
          )
        ) : null}
      </div>
    </article>
  );
}
