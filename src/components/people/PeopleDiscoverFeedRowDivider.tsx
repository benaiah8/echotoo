/**
 * Centered half-width rule between People feed rows.
 * Sits on the row's top edge so 12px + 12px padding keeps it in the gap.
 */
export default function PeopleDiscoverFeedRowDivider() {
  return (
    <div
      aria-hidden
      data-people-feed-row-divider="true"
      className="pointer-events-none absolute left-1/2 top-0 h-px w-1/2 -translate-x-1/2 bg-[color-mix(in_oklab,var(--border)_42%,transparent)]"
    />
  );
}
