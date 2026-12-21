/**
 * Diagnostic-only inert Home feed stand-in.
 * No Post, media, observers, rails, or social-action runtime.
 */

export const HOME_INERT_PLACEHOLDER_HEIGHT_PX = 280;
export const HOME_HOST_INERT_PLACEHOLDER_COUNT = 48;

export default function HomeInertFeedPlaceholder({
  index,
  label,
}: {
  index: number;
  label?: string;
}) {
  return (
    <div
      data-home-inert-item="true"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-sm"
      style={{ minHeight: HOME_INERT_PLACEHOLDER_HEIGHT_PX }}
    >
      {label ?? `Home placeholder ${index + 1}`}
    </div>
  );
}

export function HomeInertFeedList({
  count,
  marker,
}: {
  count: number;
  marker: string;
}) {
  return (
    <div
      data-home-inert-feed={marker}
      className="flex flex-col gap-3 px-3 pb-24 pt-3"
    >
      {Array.from({ length: count }, (_, index) => (
        <HomeInertFeedPlaceholder key={index} index={index} />
      ))}
    </div>
  );
}
