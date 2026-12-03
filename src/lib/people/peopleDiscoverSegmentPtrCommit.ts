/**
 * Combined / Today Discover PTR commit helper.
 *
 * Scroll chrome resets immediately; the returned Promise settles when the
 * existing deck refresh settles (resolve or reject) so useHomePullToRefresh
 * can end its spinner without a second hard refresh or a concealment timer.
 */

export type PeopleDiscoverSegmentPtrCommitInput = {
  clearScroll: () => void;
  bumpScrollResetKey: () => void;
  scrollToTop: () => void;
  /** Existing candidate refresh for this segment. */
  runRefresh: () => Promise<unknown>;
};

/**
 * Run Combined/Today PTR side effects, then await the real refresh.
 * Refresh failures settle (do not rethrow) so PTR UI always releases while
 * deck hooks keep their own error / retry state.
 */
export async function runPeopleDiscoverSegmentPtrCommit(
  input: PeopleDiscoverSegmentPtrCommitInput
): Promise<void> {
  input.clearScroll();
  input.bumpScrollResetKey();
  input.scrollToTop();
  try {
    await input.runRefresh();
  } catch {
    /* Spinner ends via Promise settle; preserve deck error surfaces. */
  }
}
