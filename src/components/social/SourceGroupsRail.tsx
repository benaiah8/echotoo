import type { SourceGroupRow } from "../../lib/social/sourceGroupTypes";
import { isSourceGroupRequestBusy } from "../../lib/sourceGroupRequestActions";
import SourceGroupCard from "./SourceGroupCard";
import { SkeletonLine, SkeletonPill } from "../ui/Skeleton";
import type { PostScheduleLabelKind } from "../../lib/postScheduleLabel";

/**
 * Vertical People-style Group list for SourceGroupsOverlay.
 * Always top-aligned — no vertical centering or layout measurement.
 */
export default function SourceGroupsRail({
  rows,
  occursLabelFor,
  scheduleLabelKindFor,
  sourceCaption,
  busyId,
  onPrimary,
  onSeePost,
  onOpenCreatorProfile,
}: {
  rows: SourceGroupRow[];
  occursLabelFor: (row: SourceGroupRow) => string | null;
  scheduleLabelKindFor?: (
    row: SourceGroupRow
  ) => PostScheduleLabelKind | null;
  sourceCaption?: string | null;
  busyId: string | null;
  onPrimary: (row: SourceGroupRow) => void;
  onSeePost?: (row: SourceGroupRow) => void;
  onOpenCreatorProfile?: (row: SourceGroupRow) => void;
}) {
  if (rows.length === 0) return null;

  return (
    <div
      className="flex w-full flex-col gap-0 px-3 pb-3 pt-4 sm:px-4"
      data-source-groups-rail="vertical"
      data-source-groups-rail-align="top"
      data-source-groups-rail-style="people"
      data-source-groups-rail-pad-top="16"
    >
      {rows.map((row) => (
        <div key={row.opportunity_id} className="w-full shrink-0">
          <SourceGroupCard
            row={row}
            occursLabel={occursLabelFor(row)}
            scheduleLabelKind={
              scheduleLabelKindFor ? scheduleLabelKindFor(row) : null
            }
            sourceCaption={sourceCaption}
            busy={
              busyId === row.opportunity_id ||
              isSourceGroupRequestBusy(row.opportunity_id)
            }
            onPrimary={() => onPrimary(row)}
            onSeePost={onSeePost ? () => onSeePost(row) : null}
            onOpenCreatorProfile={
              onOpenCreatorProfile
                ? () => onOpenCreatorProfile(row)
                : null
            }
          />
        </div>
      ))}
    </div>
  );
}

/** People-card-shaped skeletons — top-aligned. */
export function SourceGroupsRailSkeleton() {
  return (
    <div
      className="flex w-full flex-col gap-3 px-3 pb-3 pt-4 sm:px-4"
      aria-hidden
      data-source-groups-skeleton
      data-source-groups-rail-align="top"
    >
      {[0, 1].map((i) => (
        <div
          key={i}
          className="w-full rounded-xl border border-[var(--border)]/70 bg-[var(--surface)]/40 py-2.5 pl-3 pr-2"
        >
          <div className="flex items-start gap-2.5">
            <SkeletonPill className="h-11 w-11 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <SkeletonLine className="h-3.5 w-[40%]" />
              <SkeletonLine className="mt-2.5 h-4 w-[70%]" />
              <SkeletonLine className="mt-2 h-3 w-full" />
              <SkeletonLine className="mt-1.5 h-3 w-[85%]" />
              <div className="mt-2 flex gap-1.5">
                <SkeletonPill className="h-5 w-14 rounded-md" />
                <SkeletonPill className="h-5 w-20 rounded-md" />
              </div>
            </div>
            <SkeletonPill className="h-11 w-11 shrink-0 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
