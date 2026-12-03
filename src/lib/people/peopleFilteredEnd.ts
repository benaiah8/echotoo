/**
 * Whether a date-filtered People list may show the end-of-results footer.
 * Presentation only. Callers pass signals they already have.
 */
export function shouldShowPeopleFilteredEnd(input: {
  dateFilterActive: boolean;
  loaded: boolean;
  visibleCount: number;
  hasMore: boolean;
  /** In-flight page, expecting-page latch, or refresh/load still running. */
  pending: boolean;
  refreshing: boolean;
  error: boolean;
  /** Staged reveal has mounted every accepted row. */
  presentationComplete: boolean;
}): boolean {
  return (
    input.dateFilterActive &&
    input.loaded &&
    input.visibleCount > 0 &&
    !input.hasMore &&
    !input.pending &&
    !input.refreshing &&
    !input.error &&
    input.presentationComplete
  );
}

export type PeopleFilteredEndSection = {
  included: boolean;
  loaded: boolean;
  visibleCount: number;
  hasMore: boolean;
  pending: boolean;
  error: boolean;
};

/** Today: one footer after every mounted section is server-exhausted. */
export function shouldShowTodayFilteredEnd(
  sections: readonly PeopleFilteredEndSection[]
): boolean {
  const live = sections.filter((section) => section.included);
  if (live.length === 0) return false;
  if (
    live.some(
      (section) =>
        !section.loaded || section.hasMore || section.pending || section.error
    )
  ) {
    return false;
  }
  return live.some((section) => section.visibleCount > 0);
}
