import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { PiArrowCounterClockwise, PiMapPinFill, PiPencilSimple } from "react-icons/pi";
import CreateScheduleCalendarBody from "../../components/create/CreateScheduleCalendarBody";
import { usePeopleOpportunityDayCounts } from "../../hooks/usePeopleOpportunityDayCounts";
import type { PeopleCalendarSurface } from "../../api/queries/getPeopleOpportunityDayCounts";
import { useOverlayBackgroundScrollLock } from "../../hooks/useOverlayBackgroundScrollLock";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import { pickerMonthToStartYmd } from "../../lib/homeCalendarMonthCountsCache";
import { decideFiltersHandleDrag } from "../../lib/homeFiltersHandleDrag";
import {
  HOME_DATE_FILTER_DRAWER_OPTIONS,
  addisYmdToPickerDate,
  isAddisYmdBeforeToday,
  isHomeDateFilterActive,
  pickerDateToAddisYmd,
  viewerLocalOccurrence,
} from "../../lib/homeVerticalFilters";
import {
  PEOPLE_DATE_NONE,
  peopleDateBounds,
  peopleDateChoiceActive,
  registerPeopleFilterSheetCloser,
  type PeopleDateChoice,
} from "../../lib/people/peopleSearchFilter";
import { peopleUiCopy } from "./peopleUiCopy";
import { openDiscoveryLocationSheet, discoveryLocationSheetCoversFilters, registerDiscoveryLocationFiltersCloser, subscribeDiscoveryLocationSheet } from "../../lib/discoveryLocationSheet";
import {
  discoveryLocationUiVisible,
  discoverySourceDescription,
} from "../../lib/discoveryLocationSelector";
import {
  getDiscoveryLocationState,
  subscribeDiscoveryLocation,
} from "../../lib/discoveryLocation";

const glassPill =
  "rounded-full border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)] shadow-[0_2px_10px_rgba(0,0,0,0.12),0_0_14px_color-mix(in_oklab,var(--brand)_12%,transparent)]";

const sectionLabelClass =
  "w-full pb-2 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text)]/42 app-light:text-[var(--text)]/75";

const dateSectionLabelClass =
  "w-full pb-4 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text)]/42 app-light:text-[var(--text)]/75";

const sectionDividerClass =
  "mx-auto my-5 w-full max-w-[min(100%,22rem)] border-t border-[color-mix(in_oklab,var(--border)_50%,transparent)]";

const sheetSurfaceClass = [
  "relative border-t border-[var(--border)]",
  "bg-[var(--glass-bg)]",
  "backdrop-blur-[var(--glass-blur)] [-webkit-backdrop-filter:blur(var(--glass-blur))]",
  "shadow-[0_-10px_36px_rgba(0,0,0,0.18)]",
].join(" ");

const footerBarClass = [
  "relative z-[1] shrink-0",
  "grid grid-cols-[1fr_auto_1fr] items-center",
  "p-3.5",
].join(" ");

const clearButtonClass = [
  "inline-flex h-11 min-w-11 items-center justify-center gap-1 px-2",
  "bg-transparent text-[12px] font-medium text-[var(--text)]/55",
  "app-light:text-[var(--text)]/70",
  "touch-manipulation",
].join(" ");

function chipButtonClass(isSelected: boolean) {
  const base = [
    "inline-flex h-8 items-center justify-center whitespace-nowrap px-3.5",
    "text-[11px] font-medium leading-none",
    "touch-manipulation active:scale-[0.99]",
  ].join(" ");
  if (isSelected) {
    return [
      base,
      "rounded-full bg-[var(--brand)] text-[var(--brand-ink)]",
      "shadow-[0_2px_10px_rgba(0,0,0,0.18)]",
    ].join(" ");
  }
  return [base, glassPill, "text-[var(--text)]"].join(" ");
}

const DISMISS_EXIT_MS = 260;

type Props = {
  open: boolean;
  surface: PeopleCalendarSurface | null;
  query: string;
  dateChoice: PeopleDateChoice;
  userId?: string | null;
  onDateChoiceChange: (choice: PeopleDateChoice) => void;
  onClose: () => void;
};

export default function PeopleFilterSheet({
  open,
  surface,
  query,
  dateChoice,
  userId = null,
  onDateChoiceChange,
  onClose,
}: Props) {
  const calendarEnabled = open && surface != null;
  const addisToday = viewerLocalOccurrence(0);
  const selectedYmd =
    dateChoice.kind === "day"
      ? dateChoice.occursOn
      : dateChoice.kind === "preset" &&
          (dateChoice.preset === "today" || dateChoice.preset === "tomorrow")
        ? peopleDateBounds(dateChoice)?.occursFrom ?? null
        : null;

  const initialMonth = useMemo(() => {
    const anchor = selectedYmd || addisToday?.occursOn;
    const parsed = anchor ? addisYmdToPickerDate(anchor) : null;
    if (parsed) return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }, [addisToday?.occursOn, selectedYmd]);

  const [displayMonth, setDisplayMonth] = useState(initialMonth);
  const [translateY, setTranslateY] = useState(0);
  const [dragTransition, setDragTransition] = useState(false);
  const dragRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const closingRef = useRef(false);

  useOverlayBackgroundScrollLock(open, "android-overflow");
  usePublishedVideoObscuringOverlay(open, "people-filter-sheet");

  useEffect(() => {
    if (!open) return;
    setDisplayMonth(initialMonth);
    setTranslateY(0);
    closingRef.current = false;
  }, [open, initialMonth]);

  useEffect(() => {
    if (!open) return;
    return registerPeopleFilterSheetCloser(onClose);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    return registerDiscoveryLocationFiltersCloser(onClose);
  }, [open, onClose]);

  const locationCoversFilters = useSyncExternalStore(
    subscribeDiscoveryLocationSheet,
    discoveryLocationSheetCoversFilters,
    () => false
  );

  const discoveryState = useSyncExternalStore(
    subscribeDiscoveryLocation,
    getDiscoveryLocationState,
    getDiscoveryLocationState
  );
  const showDiscoveryLocation =
    surface != null && surface !== "duo" && discoveryLocationUiVisible();

  const counts = usePeopleOpportunityDayCounts({
    enabled: open && surface != null,
    surface,
    displayMonth,
    query,
    userId,
  });

  const homeDayEventCounts = useMemo(() => {
    if (!calendarEnabled) return undefined;
    if (counts.status === "loading") return { status: "loading" as const };
    if (counts.status === "error") return { status: "error" as const };
    return {
      status: "ready" as const,
      countsByYmd:
        counts.status === "ready" ? counts.countsByYmd : new Map<string, number>(),
    };
  }, [calendarEnabled, counts]);

  const selectedDates = useMemo(() => {
    if (!selectedYmd) return [];
    const day = addisYmdToPickerDate(selectedYmd);
    return day ? [day] : [];
  }, [selectedYmd]);

  const disabledDays = useCallback(
    (date: Date) => isAddisYmdBeforeToday(pickerDateToAddisYmd(date)),
    []
  );

  const handleSelectDates = useCallback(
    (dates: Date[]) => {
      const day = dates[0];
      if (!day) return;
      const ymd = pickerDateToAddisYmd(day);
      if (isAddisYmdBeforeToday(ymd)) return;
      onDateChoiceChange({ kind: "day", occursOn: ymd });
    },
    [onDateChoiceChange]
  );

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (closingRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: performance.now(),
    };
    setDragTransition(false);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onHandlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || event.pointerId !== start.id) return;
    const dy = event.clientY - start.y;
    const dx = event.clientX - start.x;
    if (dy <= 0 || Math.abs(dx) > dy) {
      setTranslateY(0);
      return;
    }
    setTranslateY(dy);
  };

  const endHandleDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || event.pointerId !== start.id) return;
    dragRef.current = null;
    const decision = decideFiltersHandleDrag({
      dx: event.clientX - start.x,
      dy: event.clientY - start.y,
      elapsedMs: performance.now() - start.t,
    });
    if (decision === "dismiss") {
      closingRef.current = true;
      onClose();
      return;
    }
    setDragTransition(true);
    setTranslateY(0);
  };

  if (!open || typeof document === "undefined") return null;

  const dateActive = peopleDateChoiceActive(dateChoice);

  return createPortal(
    <div
      className={[
        "pointer-events-none fixed inset-0 z-[100] overscroll-none",
        locationCoversFilters ? "hidden" : "",
      ].join(" ")}
      data-people-filter-sheet="true"
    >
      <button
        type="button"
        className="pointer-events-auto absolute inset-0 border-0 bg-black/28 app-light:bg-black/18"
        aria-label={peopleUiCopy.peopleFilterClose}
        onClick={onClose}
      />
      <div className="relative z-10 flex h-full w-full items-end justify-center">
        <div
          role="dialog"
          aria-modal="true"
          aria-label={peopleUiCopy.peopleFilterAria}
          data-people-filter-sheet-surface="true"
          className={[
            "pointer-events-auto flex h-auto max-h-[78%] w-full max-w-[640px] flex-col overflow-hidden rounded-t-[28px] px-4",
            sheetSurfaceClass,
          ].join(" ")}
          style={{
            marginBottom: "calc(-1 * var(--safe-area-bottom-layout, 0px))",
            paddingBottom: "var(--safe-area-bottom-layout, 0px)",
            maxHeight: "calc(100% - env(safe-area-inset-top, 0px) - 12px)",
            transform: translateY > 0 ? `translate3d(0, ${translateY}px, 0)` : undefined,
            transition: dragTransition
              ? `transform ${DISMISS_EXIT_MS}ms cubic-bezier(0.22, 1, 0.32, 1)`
              : undefined,
          }}
        >
          <div
            data-people-filter-drag-handle="true"
            className="flex h-8 shrink-0 cursor-grab touch-none items-center justify-center"
            style={{ touchAction: "none" }}
            onPointerDown={onHandlePointerDown}
            onPointerMove={onHandlePointerMove}
            onPointerUp={endHandleDrag}
            onPointerCancel={endHandleDrag}
          >
            <span className="h-1 w-11 rounded-full bg-[var(--text)]/25" aria-hidden />
          </div>
          <div
            className="min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain pt-2"
            data-people-filter-sheet-body="true"
          >
            {surface == null ? (
              <p
                className="px-4 py-10 text-center text-[14px] text-[var(--text)]/70"
                data-people-filter-calendar="unavailable"
              >
                {peopleUiCopy.peopleFilterYoursUnavailable}
              </p>
            ) : (
              <>
                {showDiscoveryLocation ? (
                  <button
                    type="button"
                    className="mx-auto mb-4 flex h-11 w-full max-w-[min(100%,22rem)] items-center gap-2 rounded-full bg-[color-mix(in_oklab,var(--surface-2)_78%,white)] px-3 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_1px_2px_rgba(0,0,0,0.28)]"
                    data-discovery-location-entry="people"
                    aria-label={`Discovery location, ${discoverySourceDescription(discoveryState).title}`}
                    onClick={() => openDiscoveryLocationSheet({ coverFilters: true })}
                  >
                    <PiMapPinFill className="h-4 w-4 shrink-0 text-[var(--brand)]" aria-hidden />
                    <span className="shrink-0 text-[13px] font-semibold text-[var(--text)]">Location</span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text)]/75">
                      {discoverySourceDescription(discoveryState).title}
                    </span>
                    <PiPencilSimple className="h-3.5 w-3.5 shrink-0 text-[var(--text)]/55" aria-hidden />
                  </button>
                ) : null}
                <section aria-labelledby="people-filters-date-heading">
                  <h3 id="people-filters-date-heading" className={dateSectionLabelClass}>
                    Date
                  </h3>
                  <div className="mx-auto flex max-w-[min(100%,26rem)] flex-wrap items-center justify-center gap-1.5">
                    {HOME_DATE_FILTER_DRAWER_OPTIONS.map((option) => {
                      const selected =
                        dateChoice.kind === "preset" &&
                        isHomeDateFilterActive(dateChoice.preset, option.value);
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={selected || undefined}
                          data-people-date-preset={option.value}
                          className={chipButtonClass(selected)}
                          onClick={() =>
                            onDateChoiceChange(
                              selected
                                ? PEOPLE_DATE_NONE
                                : { kind: "preset", preset: option.value }
                            )
                          }
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
                <div className={sectionDividerClass} role="separator" aria-hidden />
                <section aria-labelledby="people-filters-calendar-heading">
                  <h3 id="people-filters-calendar-heading" className={sectionLabelClass}>
                    Calendar
                  </h3>
                  <div
                    data-people-filter-calendar="true"
                    data-filter-calendar="true"
                    data-people-calendar-surface={surface}
                    data-people-calendar-month={pickerMonthToStartYmd(displayMonth)}
                  >
                    <CreateScheduleCalendarBody
                      pickMode="single"
                      showFooterControls={false}
                      selectedDates={selectedDates}
                      onSelectDates={handleSelectDates}
                      resetToken={open}
                      disabledDays={disabledDays}
                      startMonth={initialMonth}
                      onDisplayMonthChange={setDisplayMonth}
                      homeDayEventCounts={homeDayEventCounts}
                      dayCountNoun="opportunity"
                      dayPickerClassName="rdp-theme--full-width"
                    />
                  </div>
                  <p className="mx-auto mt-2.5 max-w-[22rem] text-center text-[10px] leading-snug text-[var(--text)]/55">
                    {peopleUiCopy.peopleFilterCountNote}
                  </p>
                </section>
              </>
            )}
          </div>
          <div className={footerBarClass} data-people-filter-footer="true">
            <button
              type="button"
              className={`${clearButtonClass} justify-self-start`}
              aria-label={peopleUiCopy.peopleFilterClear}
              onClick={() => onDateChoiceChange(PEOPLE_DATE_NONE)}
            >
              <PiArrowCounterClockwise className="h-4 w-4 shrink-0" aria-hidden />
              <span>{peopleUiCopy.peopleFilterClear}</span>
            </button>
            <button
              type="button"
              className={[
                "inline-flex h-11 min-w-[7.5rem] items-center justify-center rounded-full px-5 text-[14px] font-semibold",
                dateActive
                  ? "bg-[var(--brand)] text-[var(--brand-ink)]"
                  : "bg-white text-black app-light:bg-black app-light:text-white",
              ].join(" ")}
              data-people-filter-done="true"
              onClick={onClose}
            >
              Done
            </button>
            <span aria-hidden className={`${clearButtonClass} invisible justify-self-end`}>
              Clear
            </span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
