/**
 * Source Groups entry / list copy from authoritative post type.
 * hangout = event, experience = post.
 */

import { socialUiCopy } from "./socialUiCopy";

export type SourceGroupsContentKind = "event" | "post";

export function resolveSourceGroupsContentKind(
  postType: "hangout" | "experience" | null | undefined
): SourceGroupsContentKind {
  return postType === "hangout" ? "event" : "post";
}

/** Browse button label: `1 Group` / `N Groups`. */
export function sourceGroupsBrowseCountHeading(count: number): string {
  const n = Math.max(0, Math.floor(count));
  return n === 1 ? "1 Group" : `${n} Groups`;
}

export function sourceGroupsBrowseEntryCopy(
  postType: "hangout" | "experience" | null | undefined,
  discoverableCount: number
) {
  const kind = resolveSourceGroupsContentKind(postType);
  if (discoverableCount <= 0) {
    return {
      kind,
      description:
        kind === "event"
          ? socialUiCopy.groupEntryEmptyDescEvent
          : socialUiCopy.groupEntryEmptyDescPost,
      buttonLabel: socialUiCopy.groupEntryEmptyButton,
      empty: true as const,
    };
  }
  return {
    kind,
    description:
      kind === "event"
        ? socialUiCopy.groupEntryBrowseDescEvent
        : socialUiCopy.groupEntryBrowseDescPost,
    buttonLabel: sourceGroupsBrowseCountHeading(discoverableCount),
    empty: false as const,
  };
}

export function sourceGroupsEntryCopy(
  postType: "hangout" | "experience" | null | undefined
) {
  const kind = resolveSourceGroupsContentKind(postType);
  return {
    kind,
    createTitle: socialUiCopy.groupEntryCreateHeading,
    createDescription: socialUiCopy.groupEntryCreateDescription,
    seeTitle:
      kind === "event"
        ? socialUiCopy.groupEntrySeeEvent
        : socialUiCopy.groupEntrySeePost,
    seeEmpty:
      kind === "event"
        ? socialUiCopy.groupEntryEmptyEvent
        : socialUiCopy.groupEntryEmptyPost,
    listTitle:
      kind === "event"
        ? socialUiCopy.sourceGroupsForEvent
        : socialUiCopy.sourceGroupsForPost,
  } as const;
}
