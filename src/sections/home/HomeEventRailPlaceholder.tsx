/**
 * Inert Home Event-rail stand-in for diagnostic Rails Off.
 * No hooks, requests, observers, media, or horizontal scrolling.
 * Height follows Hangout card geometry; card count is a fixed approximation.
 */

import { HOME_EVENT_RAIL_CARD_BORDER_BOX_PX } from "../../lib/homeEventRailCardGeometry";

const PLACEHOLDER_CARD_COUNT = 3;

export default function HomeEventRailPlaceholder({
  variant,
}: {
  variant: "top" | "injected";
}) {
  return (
    <div
      className="pt-2 pb-4"
      data-home-rail-placeholder={variant}
      aria-hidden
    >
      <div className="flex gap-3 overflow-hidden rail-pad">
        {Array.from({ length: PLACEHOLDER_CARD_COUNT }).map((_, index) => (
          <div
            key={index}
            className="w-[38vw] min-w-[180px] max-w-[240px] shrink-0"
          >
            <div
              className="mb-3 box-border rounded-[14px] border border-[var(--border)] bg-[var(--text)]/5"
              style={{ height: HOME_EVENT_RAIL_CARD_BORDER_BOX_PX }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
