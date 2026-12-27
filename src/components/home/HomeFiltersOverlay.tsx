/**
 * Home filters — bottom sheet over the Home feed.
 * Presentation / dismissal only; filter transitions stay on HomePage.
 *
 * The sheet is ~78% of the viewport and anchored to the bottom. The band
 * above it is a light dismiss scrim so the feed stays recognizable.
 *
 * Preferences opens in-sheet via footer Settings (backend gated off).
 */

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  PiArrowCounterClockwise,
  PiArrowLeft,
  PiGear,
  PiMapPinFill,
  PiPencilSimple,
} from "react-icons/pi";
import { useOverlayBackgroundScrollLock } from "../../hooks/useOverlayBackgroundScrollLock";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import { decideFiltersHandleDrag } from "../../lib/homeFiltersHandleDrag";
import { acquirePullToRefreshBlock } from "../../lib/pullToRefreshBlock";
import {
  HOME_DATE_FILTER_DRAWER_OPTIONS,
  isHomeDateFilterActive,
  isHomeTypeFilterActive,
  type HomeDateFilter,
  type HomeDateFilterChip,
  type HomeViewMode,
} from "../../lib/homeVerticalFilters";
import HomeFilterCalendarPanel from "./HomeFilterCalendarPanel";
import HomeInterestsFilterSection from "./HomeInterestsFilterSection";
import HomeShowOnlyFilterSection from "./HomeShowOnlyFilterSection";
import { saveMyInterestPreferences } from "../../api/services/interestPreferences";
import {
  DEFAULT_INTEREST_PREFERENCES,
  type InterestPreferences,
} from "../../lib/interestPreferences";
import {
  type HomeFiltersSheetPane,
  type HomeInterestFilterDraft,
  clearTemporaryTags,
  discardUnsavedPreferenceDraft,
  draftDiffersFromPreferenceBaseline,
  draftHasTemporaryTags,
  filterDraftToInterestPreferencesPatch,
  interestPreferencesToFilterDraft,
} from "../../lib/homeInterestFilterDraft";
import { isHomeInterestPrefsBackendEnabled } from "../../lib/homeInterestPrefsGate";
import { DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS } from "../../lib/completedPointerTap";
import {
  clearHomeFiltersOpenGesture,
  consumeHomeFiltersOpenGestureClick,
  noteHomeFiltersBackdropPointerDown,
} from "../../lib/homeFiltersOpenGesture";
import { echoDebugNoteFilterGesture } from "../../lib/echoFeedDebug";
import {
  discoveryLocationSheetCoversFilters,
  openDiscoveryLocationSheet,
  subscribeDiscoveryLocationSheet,
} from "../../lib/discoveryLocationSheet";
import {
  discoveryLocationUiVisible,
  discoverySourceDescription,
} from "../../lib/discoveryLocationSelector";
import {
  getDiscoveryLocationState,
  subscribeDiscoveryLocation,
} from "../../lib/discoveryLocation";

/**
 * F2: Whether a backdrop click should be ignored because it may be the same
 * gesture's compatibility click that opened the overlay on pointer-up.
 * Pure helper — deadline is armed once per closed→open transition.
 * F4 adds gesture-token ownership as the primary same-gesture gate.
 */
function shouldIgnoreHomeFiltersBackdropClick(
  nowMs: number,
  ignoreUntilMs: number
): boolean {
  return ignoreUntilMs > 0 && nowMs < ignoreUntilMs;
}

type HomeFiltersDismissReason =
  | "backdrop"
  | "done"
  | "escape"
  | "android_back"
  | "drag";

/** Match Profile Settings own-sheet glass (no per-control backdrop-filter). */
export const glassPill =
  "rounded-full border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)] shadow-[0_2px_10px_rgba(0,0,0,0.12),0_0_14px_color-mix(in_oklab,var(--brand)_12%,transparent)]";

export const sectionLabelClass =
  "w-full pb-2 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text)]/42 app-light:text-[var(--text)]/75";

/** Date heading — extra air above shortcut chips (paired with tighter Social→Date divider). */
const dateSectionLabelClass =
  "w-full pb-4 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text)]/42 app-light:text-[var(--text)]/75";

/** Hairline between sections (~20px breathing room each side). */
const sectionDividerClass =
  "mx-auto my-5 w-full max-w-[min(100%,22rem)] border-t border-[color-mix(in_oklab,var(--border)_50%,transparent)]";

/** Social→Date only — less space under the hairline; Date heading gains that space. */
const socialToDateDividerClass =
  "mx-auto mt-5 mb-2.5 w-full max-w-[min(100%,22rem)] border-t border-[color-mix(in_oklab,var(--border)_50%,transparent)]";

/**
 * Filters-only dismiss layer. Light enough that the Home feed stays visible.
 * Not the shared action-sheet scrim.
 */
export const homeFiltersDismissBackdropClass = [
  "pointer-events-auto absolute inset-0 cursor-default border-0 transition-opacity",
  "bg-black/28 app-light:bg-black/18",
].join(" ");

/**
 * One sheet-level frost. Fill and blur are the shared glass tokens.
 * The dismiss scrim stays a light dim with no second blur.
 */
export const homeFiltersSheetSurfaceClass = [
  "relative border-t border-[var(--border)]",
  "bg-[var(--glass-bg)]",
  "backdrop-blur-[var(--glass-blur)] [-webkit-backdrop-filter:blur(var(--glass-blur))]",
  "shadow-[0_-10px_36px_rgba(0,0,0,0.18)]",
].join(" ");

/**
 * Same inset the bottom tab uses. The sheet fill moves into the system-nav
 * band; padding keeps controls above it. Not a second inset.
 */
export const homeFiltersSheetSafeAreaStyle: CSSProperties = {
  marginBottom: "calc(-1 * var(--safe-area-bottom-layout, 0px))",
  paddingBottom: "var(--safe-area-bottom-layout, 0px)",
};

/** Anchored footer — Clear | primary | Settings/Back balance. */
const footerBarClass = [
  "relative z-[1] shrink-0",
  "grid grid-cols-[1fr_auto_1fr] items-center",
  "p-3.5",
].join(" ");

export const doneButtonClass = (filtersActive: boolean) =>
  [
    "inline-flex h-11 min-w-[7.5rem] items-center justify-center whitespace-nowrap px-5",
    "rounded-full text-[14px] font-semibold leading-none",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
    "touch-manipulation",
    filtersActive
      ? "bg-[var(--brand)] text-[var(--brand-ink)]"
      : "bg-white text-black app-light:bg-black app-light:text-white app-dark:bg-white app-dark:text-black",
  ].join(" ");

const savePreferencesButtonClass = [
  "inline-flex h-11 min-w-[7.5rem] items-center justify-center whitespace-nowrap px-5",
  "rounded-full text-[13px] font-semibold leading-none",
  "bg-[var(--brand)] text-[var(--brand-ink)]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
  "touch-manipulation",
  "disabled:cursor-not-allowed disabled:opacity-40",
].join(" ");

const clearButtonClass = (active: boolean) =>
  [
    "inline-flex h-11 min-w-11 items-center justify-center gap-1 px-2",
    "bg-transparent text-[12px] font-medium",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
    "touch-manipulation",
    active
      ? "text-[var(--text)] app-dark:text-white/90 app-light:text-black/85"
      : "text-[var(--text)]/40 app-light:text-[var(--text)]/45",
  ].join(" ");

const iconFooterButtonClass = [
  "inline-flex h-11 w-11 items-center justify-center rounded-full",
  "text-[var(--text)]/65 hover:bg-[var(--glass-active-bg)]",
  "app-light:text-[var(--text)]/75",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
  "touch-manipulation",
].join(" ");

/** Match compact Category unselected chip (h-7 / px-3). */
export const chipButtonClass = (
  isSelected: boolean,
  options?: { disabled?: boolean }
) => {
  const base = [
    "box-border inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap px-3",
    "text-[11px] font-medium leading-none transition-[background-color,border-color]",
    "active:scale-[0.99]",
  ].join(" ");
  if (options?.disabled) {
    return [
      base,
      glassPill,
      "cursor-not-allowed pointer-events-none opacity-40",
    ].join(" ");
  }
  if (isSelected) {
    return [
      base,
      "rounded-full border border-[color-mix(in_oklab,var(--brand-ink)_22%,transparent)]",
      "bg-[var(--brand)] text-[var(--brand-ink)]",
    ].join(" ");
  }
  return [
    base,
    glassPill,
    "text-[var(--text)] hover:bg-[var(--glass-active-bg)]",
  ].join(" ");
};

export const DISMISS_EXIT_MS = 260;

export type HomeFiltersOverlayProps = {
  open: boolean;
  onClose: () => void;
  viewMode: HomeViewMode;
  dateFilter: HomeDateFilter;
  customOccursOn: string | null;
  friendsFilter: boolean;
  /** Canonical active filters (includes search) — drives Clear selected styling. */
  hasActiveFilters: boolean;
  onToggleDateFilter: (target: HomeDateFilterChip) => void;
  onSelectCustomDate: (occursOn: string) => void;
  onToggleTypeFilter: (target: "hangouts" | "experiences") => void;
  onToggleFriends: () => void;
  onClearAllFilters: () => void;
  homeRefreshEpoch?: number;
  /** Committed saved prefs (defaults while gate OFF). */
  committedInterestPreferences?: InterestPreferences;
  /** Applied session Category tags (Home `selectedTags`). */
  appliedTemporaryTags?: readonly string[];
  /** Persist temporary Category tags when Done / dismiss with applied draft. */
  onApplyTemporaryTags?: (tags: string[]) => void;
  /** After successful Save preferences RPC (gate ON only). */
  onCommittedInterestPreferencesChange?: (prefs: InterestPreferences) => void;
  /** Guests can edit a local draft, but Save cannot persist without a session. */
  preferencesCanPersist?: boolean;
};

export default function HomeFiltersOverlay({
  open,
  onClose,
  viewMode,
  dateFilter,
  customOccursOn,
  friendsFilter,
  hasActiveFilters,
  onToggleDateFilter,
  onSelectCustomDate,
  onToggleTypeFilter,
  onToggleFriends,
  onClearAllFilters,
  homeRefreshEpoch = 0,
  committedInterestPreferences = DEFAULT_INTEREST_PREFERENCES,
  appliedTemporaryTags = [],
  onApplyTemporaryTags,
  onCommittedInterestPreferencesChange,
  preferencesCanPersist = false,
}: HomeFiltersOverlayProps) {
  const playAnimatedDismissRef = useRef<() => void>(() => {});
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  /** F2: ignore same-gesture click on the newly mounted dismiss scrim. */
  const ignoreBackdropUntilMsRef = useRef(0);
  const sheetPaneRef = useRef<HomeFiltersSheetPane>("filters");
  const dragRef = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
  } | null>(null);
  const [translateY, setTranslateY] = useState(0);
  const [dragTransition, setDragTransition] = useState(false);
  const [interestDraft, setInterestDraft] = useState<HomeInterestFilterDraft>(
    () => ({
      ...interestPreferencesToFilterDraft(committedInterestPreferences),
      temporaryTags: [...appliedTemporaryTags],
    })
  );
  const [sheetPane, setSheetPane] = useState<HomeFiltersSheetPane>("filters");
  sheetPaneRef.current = sheetPane;
  const [trackedOpen, setTrackedOpen] = useState(open);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsSaveError, setPrefsSaveError] = useState<string | null>(null);
  const backendEnabled = isHomeInterestPrefsBackendEnabled();
  const canSavePreferences = backendEnabled && preferencesCanPersist;
  const prefsBaselineRef = useRef(committedInterestPreferences);
  prefsBaselineRef.current = committedInterestPreferences;

  const hydrateDraftFromCommitted = () => ({
    ...interestPreferencesToFilterDraft(committedInterestPreferences),
    temporaryTags: [...appliedTemporaryTags],
  });

  if (open !== trackedOpen) {
    setTrackedOpen(open);
    setTranslateY(0);
    setDragTransition(false);
    closingRef.current = false;
    dragRef.current = null;
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    // Fresh sheet session — hydrate committed prefs + applied Category tags.
    if (open) {
      // F2: arm once per closed→open so the opening gesture's click cannot dismiss.
      ignoreBackdropUntilMsRef.current =
        performance.now() + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS;
      setSheetPane("filters");
      setPrefsSaveError(null);
      setPrefsSaving(false);
      setInterestDraft(hydrateDraftFromCommitted());
    }
  }

  useOverlayBackgroundScrollLock(open, "android-overflow");
  usePublishedVideoObscuringOverlay(open, "home-filters-overlay");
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

  useEffect(() => {
    if (!open) return;
    return acquirePullToRefreshBlock();
  }, [open]);

  const reducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const playAnimatedDismiss = (reason: HomeFiltersDismissReason) => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragRef.current = null;
    clearHomeFiltersOpenGesture();
    echoDebugNoteFilterGesture({
      phase: "close_intent",
      reason,
    });
    if (reducedMotion()) {
      onClose();
      return;
    }
    setDragTransition(true);
    setTranslateY(
      typeof window === "undefined" ? 480 : Math.max(window.innerHeight, 480)
    );
    if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, DISMISS_EXIT_MS);
  };

  playAnimatedDismissRef.current = () => playAnimatedDismiss("drag");

  useEffect(() => {
    return () => {
      if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const onHandlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (closingRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    dragRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
    };
    setDragTransition(false);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onHandlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || e.pointerId !== start.id || closingRef.current) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dy <= 0 || Math.abs(dx) > dy) {
      if (!reducedMotion()) setTranslateY(0);
      return;
    }
    if (reducedMotion()) return;
    setTranslateY(dy);
  };

  const endHandleDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || e.pointerId !== start.id) return;
    dragRef.current = null;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const decision = decideFiltersHandleDrag({
      dx,
      dy,
      elapsedMs: performance.now() - start.t,
    });
    if (decision === "dismiss") {
      playAnimatedDismiss("drag");
      return;
    }
    setDragTransition(!reducedMotion());
    setTranslateY(0);
  };

  const leavePreferencesWithoutSaveRef = useRef(() => {});
  const leavePreferencesWithoutSave = () => {
    setInterestDraft((d) =>
      discardUnsavedPreferenceDraft(d, prefsBaselineRef.current)
    );
    setPrefsSaveError(null);
    setSheetPane("filters");
  };
  leavePreferencesWithoutSaveRef.current = leavePreferencesWithoutSave;

  const applyTemporaryAndDismissRef = useRef<
    (reason: Exclude<HomeFiltersDismissReason, "drag">) => void
  >(() => {});
  const applyTemporaryAndDismiss = (
    reason: Exclude<HomeFiltersDismissReason, "drag">
  ) => {
    onApplyTemporaryTags?.([...interestDraft.temporaryTags]);
    playAnimatedDismiss(reason);
  };
  applyTemporaryAndDismissRef.current = applyTemporaryAndDismiss;

  const prefsDirty = draftDiffersFromPreferenceBaseline(
    interestDraft,
    committedInterestPreferences
  );

  const savePreferences = async () => {
    if (!canSavePreferences || prefsSaving) return;
    setPrefsSaving(true);
    setPrefsSaveError(null);
    try {
      const saved = await saveMyInterestPreferences(
        filterDraftToInterestPreferencesPatch(interestDraft)
      );
      onCommittedInterestPreferencesChange?.(saved);
      prefsBaselineRef.current = saved;
      setSheetPane("filters");
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Could not save preferences. Try again.";
      setPrefsSaveError(message);
    } finally {
      setPrefsSaving(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (discoveryLocationSheetCoversFilters()) return;
        e.preventDefault();
        if (sheetPaneRef.current === "preferences") {
          leavePreferencesWithoutSaveRef.current();
          return;
        }
        applyTemporaryAndDismissRef.current("escape");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const unsubAndroid = subscribeAndroidHardwareBack(() => {
      if (discoveryLocationSheetCoversFilters()) return;
      if (sheetPaneRef.current === "preferences") {
        leavePreferencesWithoutSaveRef.current();
        return;
      }
      applyTemporaryAndDismissRef.current("android_back");
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsubAndroid();
    };
  }, [open]);

  if (!open) return null;

  const eventsSelected =
    isHomeTypeFilterActive(viewMode, "hangouts") &&
    dateFilter === "none" &&
    !customOccursOn;
  const placesSelected = isHomeTypeFilterActive(viewMode, "experiences");
  const inPreferences = sheetPane === "preferences";
  const filtersClearActive =
    hasActiveFilters || draftHasTemporaryTags(interestDraft);

  return createPortal(
    <div
      className={[
        "fixed inset-0 z-[100] overscroll-none pointer-events-none",
        locationCoversFilters ? "hidden" : "",
      ].join(" ")}
      data-home-filters-overlay="true"
      data-tour-target="home-filter-panel"
      role="presentation"
    >
      <button
        type="button"
        className={homeFiltersDismissBackdropClass}
        aria-label="Dismiss filters"
        data-home-filters-backdrop="true"
        onPointerDown={() => {
          // F4: a real new backdrop press ends opening-gesture ownership.
          noteHomeFiltersBackdropPointerDown();
        }}
        onClick={() => {
          // F4 primary: consume retargeted opening-gesture click (any delay).
          if (consumeHomeFiltersOpenGestureClick()) {
            echoDebugNoteFilterGesture({
              phase: "click_deduped",
              reason: "backdrop_open_gesture",
            });
            return;
          }
          // F2 secondary: short wall-clock window after open (keyboard path).
          if (
            shouldIgnoreHomeFiltersBackdropClick(
              performance.now(),
              ignoreBackdropUntilMsRef.current
            )
          ) {
            echoDebugNoteFilterGesture({
              phase: "click_deduped",
              reason: "backdrop_time_window",
            });
            return;
          }
          applyTemporaryAndDismiss("backdrop");
        }}
      />

      <div
        role="presentation"
        data-home-filters-shell="true"
        className="relative z-10 flex h-full w-full items-end justify-center pointer-events-none"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={inPreferences ? "Preferences" : "Filters"}
          data-home-filters-content="true"
          data-home-filters-sheet="true"
          data-home-filters-active-pane={sheetPane}
          className={[
            "pointer-events-auto flex h-[78%] w-full max-w-[640px] flex-col",
            "overflow-hidden rounded-t-[28px]",
            "px-4",
            homeFiltersSheetSurfaceClass,
          ].join(" ")}
          style={{
            ...homeFiltersSheetSafeAreaStyle,
            maxHeight:
              "calc(100% - env(safe-area-inset-top, 0px) - 12px)",
            transform:
              translateY > 0 ? `translate3d(0, ${translateY}px, 0)` : undefined,
            transition: dragTransition
              ? `transform ${DISMISS_EXIT_MS}ms cubic-bezier(0.22, 1, 0.32, 1)`
              : undefined,
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            data-home-filters-drag-handle="true"
            className="flex h-8 shrink-0 cursor-grab items-center justify-center touch-none"
            style={{ touchAction: "none" }}
            onPointerDown={onHandlePointerDown}
            onPointerMove={onHandlePointerMove}
            onPointerUp={endHandleDrag}
            onPointerCancel={endHandleDrag}
          >
            <span
              className="h-1 w-11 rounded-full bg-[var(--text)]/25 app-light:bg-[var(--text)]/35"
              aria-hidden
            />
          </div>

          <div
            data-home-filters-scroll="true"
            className={[
              "min-h-0 flex-1",
              "overflow-y-auto overflow-x-hidden overscroll-contain scroll-hide",
              "pt-2 pb-2 [-webkit-overflow-scrolling:touch]",
            ].join(" ")}
            style={{ touchAction: "pan-y" }}
          >
            {inPreferences ? (
              <HomeInterestsFilterSection
                draft={interestDraft}
                onDraftChange={setInterestDraft}
                active={inPreferences}
              />
            ) : (
              <>
                {discoveryLocationUiVisible() ? (
                  <button
                    type="button"
                    className="mx-auto mb-3 flex h-11 w-full max-w-[min(100%,22rem)] items-center gap-2 rounded-full bg-[color-mix(in_oklab,var(--surface-2)_78%,white)] px-3 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_1px_2px_rgba(0,0,0,0.28)]"
                    data-discovery-location-entry="true"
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
                <section aria-labelledby="home-filters-social-heading">
                  <h3
                    id="home-filters-social-heading"
                    className={sectionLabelClass}
                  >
                    Social
                  </h3>
                  <div className="mx-auto flex max-w-[min(100%,22rem)] flex-wrap items-center justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleFriends}
                      className={chipButtonClass(friendsFilter)}
                      aria-pressed={friendsFilter || undefined}
                    >
                      Friends
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTypeFilter("hangouts")}
                      className={chipButtonClass(eventsSelected)}
                      aria-pressed={eventsSelected || undefined}
                    >
                      Events
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTypeFilter("experiences")}
                      className={chipButtonClass(placesSelected)}
                      aria-pressed={placesSelected || undefined}
                    >
                      Posts
                    </button>
                  </div>
                </section>

                <div
                  className={socialToDateDividerClass}
                  role="separator"
                  aria-hidden
                  data-home-filters-divider="social-date"
                />

                <section
                  data-tour-target="home-filter-dates"
                  aria-labelledby="home-filters-date-heading"
                >
                  <h3
                    id="home-filters-date-heading"
                    className={dateSectionLabelClass}
                  >
                    Date
                  </h3>
                  <div
                    className="w-full min-w-0 overflow-x-auto overflow-y-hidden overscroll-x-contain scroll-hide px-3"
                    data-home-filters-date-scroll="horizontal"
                    style={{ touchAction: "pan-x" }}
                  >
                    <div className="mx-auto flex w-max max-w-none flex-nowrap items-center gap-1.5 px-1">
                      {HOME_DATE_FILTER_DRAWER_OPTIONS.map((option) => {
                        const isSelected =
                          option.enabled &&
                          isHomeDateFilterActive(dateFilter, option.value);
                        return (
                          <button
                            key={option.value}
                            type="button"
                            disabled={!option.enabled}
                            aria-disabled={!option.enabled || undefined}
                            aria-pressed={isSelected || undefined}
                            title={option.enabled ? undefined : "Coming soon"}
                            onClick={() => {
                              if (!option.enabled) return;
                              onToggleDateFilter(option.value);
                            }}
                            className={chipButtonClass(isSelected, {
                              disabled: !option.enabled,
                            })}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>

                <div
                  className={sectionDividerClass}
                  role="separator"
                  aria-hidden
                  data-home-filters-divider="date-category"
                />

                <HomeShowOnlyFilterSection
                  draft={interestDraft}
                  onDraftChange={setInterestDraft}
                />

                <div
                  className={sectionDividerClass}
                  role="separator"
                  aria-hidden
                  data-home-filters-divider="category-calendar"
                />

                <section aria-labelledby="home-filters-calendar-heading">
                  <h3
                    id="home-filters-calendar-heading"
                    className={sectionLabelClass}
                  >
                    Calendar
                  </h3>
                  <div className="w-full min-w-0">
                    <HomeFilterCalendarPanel
                      customOccursOn={customOccursOn}
                      onSelectCustomDate={onSelectCustomDate}
                      calendarVisible={open && !inPreferences}
                      friendsFilter={friendsFilter}
                      homeRefreshEpoch={homeRefreshEpoch}
                      resetToken={open}
                    />
                  </div>
                  <p
                    className="mx-auto mt-2.5 max-w-[22rem] text-center text-[10px] leading-snug text-[var(--text)]/55"
                    role="note"
                  >
                    Numbers show how many events are available on that day.
                  </p>
                </section>
              </>
            )}
          </div>

          <div
            className={footerBarClass}
            data-home-filters-bottom-actions="true"
            data-home-filters-footer-pane={sheetPane}
          >
            {inPreferences ? (
              <button
                type="button"
                onClick={leavePreferencesWithoutSave}
                aria-label="Back to filters"
                data-home-filters-back="true"
                className={`${clearButtonClass(true)} justify-self-start gap-1`}
              >
                <PiArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
                <span>Back</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!filtersClearActive) return;
                  setInterestDraft((d) => clearTemporaryTags(d));
                  onClearAllFilters();
                }}
                aria-label="Clear all filters"
                aria-pressed={filtersClearActive || undefined}
                disabled={!filtersClearActive}
                data-home-filters-clear-active={
                  filtersClearActive ? "true" : "false"
                }
                className={`${clearButtonClass(filtersClearActive)} justify-self-start disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <PiArrowCounterClockwise
                  className="h-4 w-4 shrink-0"
                  aria-hidden
                />
                <span>Clear</span>
              </button>
            )}

            {inPreferences ? (
              <div className="flex flex-col items-center gap-1">
                <button
                  type="button"
                  className={savePreferencesButtonClass}
                  aria-label="Save preferences"
                  data-home-interests-save="true"
                  disabled={!canSavePreferences || prefsSaving || !prefsDirty}
                  title={
                    canSavePreferences
                      ? undefined
                      : backendEnabled
                        ? "Sign in to save preferences"
                        : "Saving unlocks after the Interests update is enabled"
                  }
                  onClick={() => {
                    void savePreferences();
                  }}
                >
                  {prefsSaving ? "Saving…" : "Save preferences"}
                </button>
                {prefsSaveError ? (
                  <p
                    className="max-w-[14rem] text-center text-[10px] leading-snug text-[var(--danger)]"
                    data-home-interests-save-error="true"
                    role="alert"
                  >
                    {prefsSaveError}
                  </p>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className={doneButtonClass(hasActiveFilters)}
                aria-label="Done"
                onClick={() => applyTemporaryAndDismiss("done")}
              >
                Done
              </button>
            )}

            {inPreferences ? (
              <span aria-hidden className="justify-self-end w-11" />
            ) : (
              <button
                type="button"
                className={`${iconFooterButtonClass} justify-self-end`}
                aria-label="Open preferences"
                data-home-filters-settings="true"
                onClick={() => setSheetPane("preferences")}
              >
                <PiGear className="h-5 w-5" aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
