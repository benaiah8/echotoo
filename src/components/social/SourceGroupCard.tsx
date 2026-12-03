/**
 * Feed source-browse Group card — People Space Groups visual + heart rail.
 * Adapts SourceGroupRow → PeopleGroupUpFeedCard without changing People types.
 */

import PeopleGroupUpFeedCard from "../people/PeopleGroupUpFeedCard";
import type { PeopleFeedHeartState } from "../people/PeopleFeedActionRail";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";
import { GROUP_ACTIVE_MEMBER_CAP } from "../../lib/groupActiveMemberCap";
import type { SourceGroupRow } from "../../lib/social/sourceGroupTypes";
import type { PostScheduleLabelKind } from "../../lib/postScheduleLabel";

export default function SourceGroupCard({
  row,
  occursLabel,
  scheduleLabelKind = null,
  sourceCaption,
  busy,
  onPrimary,
  onSeePost,
  onOpenCreatorProfile,
}: {
  row: SourceGroupRow;
  occursLabel: string | null;
  scheduleLabelKind?: PostScheduleLabelKind | null;
  /** Post caption for this overlay’s source (People-style caption block). */
  sourceCaption?: string | null;
  busy?: boolean;
  onPrimary: () => void;
  onSeePost?: (() => void) | null;
  onOpenCreatorProfile?: (() => void) | null;
}) {
  const isFull =
    row.viewer_state === "none" &&
    row.member_count >= GROUP_ACTIVE_MEMBER_CAP;
  const pending = row.viewer_state === "pending";
  const member =
    row.viewer_state === "member" || row.viewer_state === "owner";
  const isOwner = row.viewer_state === "owner";
  const creatorName =
    row.organizer_display_name?.trim() ||
    row.organizer_username?.trim() ||
    null;

  const heartLabel = member
    ? peopleUiCopy.groupUpShellOpen
    : pending
      ? peopleUiCopy.groupUpBrowseRequested
      : peopleUiCopy.groupUpShellRequest;

  let heartState: PeopleFeedHeartState = "idle";
  if (busy || isFull) heartState = "disabled";
  else if (member) heartState = "active";
  else if (pending) heartState = "pending";

  return (
    <div
      className={[
        /* Feed-overlay-only surface + border — does not change People Space cards. */
        "[&_[data-people-group-up-card]]:border-[color-mix(in_oklab,var(--text)_16%,var(--border))]",
        "[&_[data-people-group-up-card]]:bg-[color-mix(in_oklab,var(--surface)_78%,#0a0a0c)]",
        "app-light:[&_[data-people-group-up-card]]:border-[color-mix(in_oklab,var(--text)_12%,var(--border))]",
        "app-light:[&_[data-people-group-up-card]]:bg-[color-mix(in_oklab,var(--surface)_92%,white)]",
        "app-dark:[&_[data-people-group-up-card]]:border-white/30",
        "app-dark:[&_[data-people-group-up-card]]:bg-[color-mix(in_oklab,var(--surface-2)_72%,#050506)]",
      ].join(" ")}
      data-source-group-card
      data-source-group-card-surface="overlay"
      data-viewer-state={row.viewer_state}
    >
      <PeopleGroupUpFeedCard
        opportunityId={row.opportunity_id}
        isCurrent={false}
        creatorName={creatorName}
        creatorAvatarUrl={row.organizer_avatar_url}
        creatorEchoPreset={row.organizer_echo_preset}
        creatorUserId={row.organizer_user_id}
        onOpenCreatorProfile={onOpenCreatorProfile ?? null}
        groupTitle={row.group_title}
        groupDescription={row.group_description}
        sourceCaption={sourceCaption?.trim() || null}
        scheduleLabel={occursLabel}
        scheduleLabelKind={scheduleLabelKind}
        postType={
          row.source_type === "hangout" || row.source_type === "experience"
            ? row.source_type
            : null
        }
        onSeePost={onSeePost ?? null}
        showYoursBadge={isOwner}
        heartLabel={heartLabel}
        heartState={heartState}
        onHeart={onPrimary}
        messageLabel={member ? "Open chat" : null}
        onMessage={member ? onPrimary : null}
      />
    </div>
  );
}
