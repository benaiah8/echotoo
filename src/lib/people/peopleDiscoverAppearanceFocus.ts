/**
 * Discover appearance focus — presentation only.
 * Matches PeopleFeedList's 35% viewport mid-line focus (Events filtered path).
 * Does not record seen-history or start network work.
 */

/** Fraction of usable scrollport height for the focus probe line. */
export const PEOPLE_DISCOVER_FOCUS_VIEWPORT_FRACTION = 0.35;

/** Bottom pad doubles as BottomTab overlay height for focus geometry. */
export function peopleFeedListBottomChromePx(root: HTMLElement): number {
  const px = parseFloat(getComputedStyle(root).paddingBottom);
  return Number.isFinite(px) && px > 0 ? px : 0;
}

/**
 * Resolve which Discover appearance (or feed opportunity) sits on the focus line.
 * Prefer `[data-people-discover-appearance]`; fall back to opportunity rows.
 */
export function resolvePeopleFeedFocusId(opts: {
  root: HTMLElement;
  previousFocus: string | null;
}): string | null {
  const visibleHeight = Math.max(
    0,
    opts.root.clientHeight - peopleFeedListBottomChromePx(opts.root)
  );
  const mid =
    opts.root.scrollTop +
    visibleHeight * PEOPLE_DISCOVER_FOCUS_VIEWPORT_FRACTION;
  const appearanceRows = opts.root.querySelectorAll<HTMLElement>(
    "[data-people-discover-appearance]"
  );
  const rows =
    appearanceRows.length > 0
      ? appearanceRows
      : opts.root.querySelectorAll<HTMLElement>(
          "[data-people-feed-opportunity]"
        );
  let nextFocus: string | null = opts.previousFocus;
  for (const row of rows) {
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (mid >= top && mid <= bottom) {
      nextFocus =
        row.dataset.peopleDiscoverAppearance ??
        row.dataset.peopleFeedOpportunity ??
        null;
      break;
    }
  }
  return nextFocus;
}

/** Skip React updates when the focused identity is unchanged or empty. */
export function shouldUpdatePeopleFeedFocusId(
  previous: string | null,
  next: string | null
): boolean {
  return next != null && next !== previous;
}
