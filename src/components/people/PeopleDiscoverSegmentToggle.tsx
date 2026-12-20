/**
 * Compact Today | Events | Plans control under Discover.
 * Today is a date toggle. Events and Plans are an optional type.
 * Tapping the active type clears it.
 */
import { useEffect, useState } from "react";
import { useTabActive } from "../../router/PersistentTabContainer.new";
import { acquirePullToRefreshBlock } from "../../lib/pullToRefreshBlock";
import { PiInfo } from "react-icons/pi";
import ConfirmDialog from "../ui/ConfirmDialog";
import PeopleDateClearButton from "./PeopleDateClearButton";
import { PEOPLE_FEED_TOP_NAV_H_PX } from "../../lib/people/peopleFeedLayout";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";
import type { DiscoverTypeFocus } from "../../lib/people/peopleDiscoverToday";
import { discoverVisibleFeed } from "../../lib/people/peopleDiscoverToday";

/**
 * Visible shell height: 4px pad + 18px chip + 4px pad (matches Groups browse).
 * Keep in sync with shell `p-1` + chip `h-[18px]`.
 */
export const PEOPLE_DISCOVER_SEGMENT_TOGGLE_H_PX = 26;

/**
 * Content clearance below the absolute segment toggle (Phase 3D):
 * 4px under-nav gap + shell + 6px before first card.
 * Compose with {@link peopleDuoModernScrollTopInset} (nav chrome without the
 * extra list gap) so Discover does not double-count TOP_NAV_TO_LIST_GAP.
 */
export const PEOPLE_DISCOVER_SEGMENT_CLEARANCE_PX =
  4 + PEOPLE_DISCOVER_SEGMENT_TOGGLE_H_PX + 6;

export type PeopleDiscoverSegmentToggleProps = {
  todayOn: boolean;
  typeFocus: DiscoverTypeFocus;
  onToggleToday: () => void;
  onToggleType: (type: "events" | "plans") => void;
  onClearDate?: () => void;
};

const SHELL_CLASS = [
  "relative inline-flex w-fit max-w-full flex-nowrap items-center justify-center gap-1",
  "overflow-visible rounded-full p-1",
  "border border-[var(--bottom-tab-border)]",
  "bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur)]",
  "[-webkit-backdrop-filter:blur(var(--glass-blur))]",
  "shadow-[0_2px_12px_rgba(0,0,0,0.10)]",
  "app-dark:shadow-[0_2px_16px_rgba(0,0,0,0.5)]",
].join(" ");

function chipVisualClass(isSelected: boolean): string {
  return [
    "relative z-[1] inline-flex items-center justify-center whitespace-nowrap rounded-full border-0",
    "text-[11px] font-semibold leading-none tracking-tight",
            "h-[18px] min-h-[18px] px-2.5 py-0",
    "transition-[transform,background-color,color,box-shadow] duration-200",
    "motion-reduce:transition-none",
    isSelected
      ? [
          "bg-[var(--brand)] text-[var(--brand-ink)]",
          "shadow-[0_2px_12px_rgba(0,0,0,0.35)]",
          "border border-[color-mix(in_oklab,var(--brand-ink)_22%,transparent)]",
        ].join(" ")
      : [
          "bg-neutral-800 text-white shadow-sm",
          "hover:bg-neutral-900",
          "app-dark:bg-white/[0.88] app-dark:text-neutral-900 app-dark:shadow-[0_1px_6px_rgba(0,0,0,0.25)]",
          "app-dark:hover:bg-white",
        ].join(" "),
  ].join(" ");
}

const HIT_CLASS = [
  "relative z-0 inline-flex h-[18px] w-auto shrink-0 items-center justify-center",
  "border-0 bg-transparent p-0",
  "touch-manipulation active:scale-[0.96]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
  "focus-visible:outline-[var(--brand)]",
].join(" ");

const HIT_EXPAND_CLASS =
  "pointer-events-auto absolute left-1/2 top-1/2 z-0 h-11 w-11 -translate-x-1/2 -translate-y-1/2";

const SEGMENTS: { id: "today" | "events" | "plans"; label: string }[] = [
  { id: "today", label: peopleUiCopy.discoverSegmentToday },
  { id: "events", label: peopleUiCopy.discoverSegmentEvents },
  { id: "plans", label: peopleUiCopy.discoverSegmentPlans },
];

export default function PeopleDiscoverSegmentToggle({
  todayOn,
  typeFocus,
  onToggleToday,
  onToggleType,
  onClearDate,
}: PeopleDiscoverSegmentToggleProps) {
  const [infoOpen, setInfoOpen] = useState(false);
  const peopleTabVisible = useTabActive("people");

  useEffect(() => {
    if (peopleTabVisible) return;
    setInfoOpen(false);
  }, [peopleTabVisible]);

  useEffect(() => {
    if (!infoOpen) return;
    return acquirePullToRefreshBlock();
  }, [infoOpen]);

  return (
    <div
      className="pointer-events-none absolute inset-x-0 z-[32] flex justify-center px-[var(--people-feed-gutter,var(--gutter))]"
      style={{
        top: `calc(var(--safe-area-top-layout, 0px) + var(--people-feed-top-nav-safe-gap, 10px) + var(--people-feed-top-nav-h, ${PEOPLE_FEED_TOP_NAV_H_PX}px) + 4px)`,
      }}
      data-people-discover-segment-toggle="true"
      data-people-discover-segment={discoverVisibleFeed({ todayOn, typeFocus })}
    >
      <div
        role="tablist"
        aria-label={peopleUiCopy.discoverSegmentAria}
        className={`pointer-events-auto ${SHELL_CLASS}`}
        data-ios-frost=""
      >
        <button
          type="button"
          aria-label={peopleUiCopy.discoverSegmentInfoAria}
          data-people-discover-segment-info="true"
          className={[
            "relative z-[1] inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
            "border border-black/20 bg-transparent text-[var(--text)]",
            "app-light:border-black/25 app-dark:border-white/25",
            "touch-manipulation active:scale-[0.96]",
            "before:absolute before:-inset-2 before:content-['']",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
            "focus-visible:outline-[var(--brand)]",
          ].join(" ")}
          onClick={() => setInfoOpen(true)}
        >
          <PiInfo className="h-2.5 w-2.5" aria-hidden />
        </button>
        {SEGMENTS.map((item) => {
          const selected = item.id === "today" ? todayOn : typeFocus === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={item.label}
              data-people-discover-segment-tab={item.id}
              data-people-discover-segment-tab-active={selected ? "true" : "false"}
              className={HIT_CLASS}
              onClick={() => {
                if (item.id === "today") onToggleToday();
                else onToggleType(item.id);
              }}
            >
              <span className={HIT_EXPAND_CLASS} aria-hidden />
              <span className={chipVisualClass(selected)} aria-hidden>
                {item.label}
              </span>
            </button>
          );
        })}
        {onClearDate ? (
          <PeopleDateClearButton
            onClick={onClearDate}
            label={peopleUiCopy.discoverFiltersClear}
          />
        ) : null}
      </div>
      <ConfirmDialog
        open={infoOpen && peopleTabVisible}
        onClose={() => setInfoOpen(false)}
        title={peopleUiCopy.discoverSegmentInfoTitle}
        message={
          <div className="flex flex-col gap-3">
            <p className="m-0">
              <span className="font-semibold text-[var(--text)]">
                {peopleUiCopy.discoverSegmentToday}.{" "}
              </span>
              {peopleUiCopy.discoverSegmentInfoToday}
            </p>
            <div className="h-px bg-[var(--text)]/20" role="separator" aria-hidden />
            <p className="m-0">
              <span className="font-semibold text-[var(--text)]">
                {peopleUiCopy.discoverSegmentEvents}.{" "}
              </span>
              {peopleUiCopy.discoverSegmentInfoEvents}
            </p>
            <div
              className="h-px bg-[var(--text)]/20"
              role="separator"
              aria-hidden
            />
            <p className="m-0">
              <span className="font-semibold text-[var(--text)]">
                {peopleUiCopy.discoverSegmentPlans}.{" "}
              </span>
              {peopleUiCopy.discoverSegmentInfoPlans}
            </p>
          </div>
        }
        hideCancel
        confirmLabel={peopleUiCopy.discoverInfoDismiss}
        confirmVariant="primary"
        onConfirm={() => setInfoOpen(false)}
      />
    </div>
  );
}
