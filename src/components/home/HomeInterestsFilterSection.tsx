/**
 * Preferences — two compact selected boxes + one shared tag browser.
 * Persists via owner RPCs when HOME_INTEREST_PREFS_BACKEND_ENABLED is true
 * (local Vite development only; production builds stay off).
 *
 * Bounded server catalog (Phase 4D.5) with static starter fallback.
 * One shared browser for Interested / Not Interested (no dual fetch).
 * Saved preference chips stay visible even when absent from popular results.
 */

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { PiCheck, PiInfo, PiMagnifyingGlass, PiX } from "react-icons/pi";
import ConfirmDialog from "../ui/ConfirmDialog";
import { formatHashtagForDisplay } from "../../lib/createFlowLimits";
import {
  HOME_INTEREST_INFO_MESSAGE,
  HOME_INTEREST_INFO_TITLE,
  type HomeInterestFilterDraft,
  addExcludedTag,
  addInterestedTag,
  clearSavedPreferenceDraft,
  draftHasSavedPreferenceEdits,
  removeExcludedTag,
  removeInterestedTag,
  setIncludeUntagged,
} from "../../lib/homeInterestFilterDraft";
import {
  HOME_PREFS_BROWSER_LIST_MAX_H,
  HOME_PREFS_SELECTED_LIST_MAX_H,
} from "../../lib/homeInterestTagCatalog";
import {
  boundedCatalogSourceToHomeAttr,
  formatBoundedTagUseCount,
} from "../../lib/boundedTagCatalog";
import { useBoundedTagCatalogBrowser } from "../../hooks/useBoundedTagCatalogBrowser";

export type PreferenceBrowseMode = "interested" | "excluded";

/**
 * At/above this count the list uses a definite fixed height so nested
 * overflow scrolling works inside the sheet (height:auto is unreliable).
 */
export const HOME_PREFS_LIST_FIXED_HEIGHT_MIN_TAGS = 12;

const glassPill =
  "rounded-full border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)]";

const groupTitleClass =
  "mb-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text)]/55 app-light:text-[var(--text)]/70";

const chipShell =
  "box-border inline-flex h-7 max-w-full shrink-0 items-center gap-1 px-3 text-[11px] font-medium leading-none touch-manipulation";

const selectedInterestChipClass = [
  chipShell,
  "rounded-full border border-[color-mix(in_oklab,var(--green-text)_40%,transparent)]",
  "bg-[color-mix(in_oklab,var(--green-bg)_85%,var(--surface))] text-[var(--text)]",
  "app-light:bg-[var(--green-bg)]",
].join(" ");

const selectedExcludedChipClass = [
  chipShell,
  "rounded-full border border-[color-mix(in_oklab,var(--danger)_45%,transparent)]",
  "bg-[color-mix(in_oklab,var(--danger)_14%,var(--surface))] text-[var(--text)]",
  "app-light:bg-[color-mix(in_oklab,var(--danger)_9%,white)]",
].join(" ");

const availableChipClass =
  `${glassPill} ${chipShell} text-[var(--text)] hover:bg-[var(--glass-active-bg)]`;

const quietButtonClass = [
  "inline-flex h-8 items-center justify-center whitespace-nowrap px-3",
  "rounded-full text-[11px] font-medium",
  "border border-[var(--border)] bg-transparent text-[var(--text)]/70",
  "app-light:text-[var(--text)]/80",
  "disabled:cursor-not-allowed disabled:opacity-40",
  "touch-manipulation",
].join(" ");

const searchInputClass = [
  "h-9 w-full rounded-full border border-[var(--border)]",
  "bg-[var(--surface)]/60 pl-9 pr-3 text-[12px] text-[var(--text)]",
  "placeholder:text-[var(--text)]/40",
  "app-light:bg-[var(--surface)]/80",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]",
].join(" ");

const modeLabelButtonClass = (active: boolean, tone: PreferenceBrowseMode) => {
  const base = [
    "inline-flex h-9 min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5",
    "rounded-full px-2.5 text-[12px] font-semibold leading-none",
    "touch-manipulation transition-[background-color,border-color,color,opacity]",
  ].join(" ");
  if (tone === "excluded") {
    return [
      base,
      active
        ? [
            "border border-[color-mix(in_oklab,var(--danger)_55%,var(--border))]",
            "bg-[color-mix(in_oklab,var(--danger)_22%,transparent)] text-[var(--danger)]",
          ].join(" ")
        : [
            "border border-transparent",
            "text-[color-mix(in_oklab,var(--danger)_55%,var(--text))] opacity-75",
          ].join(" "),
    ].join(" ");
  }
  return [
    base,
    active
      ? [
          "border border-[color-mix(in_oklab,var(--green-text)_50%,var(--border))]",
          "bg-[color-mix(in_oklab,var(--green-text)_20%,transparent)] text-[var(--green-text)]",
        ].join(" ")
      : [
          "border border-transparent",
          "text-[color-mix(in_oklab,var(--green-text)_55%,var(--text))] opacity-75",
        ].join(" "),
  ].join(" ");
};

function selectedBoxShellClass(
  tone: PreferenceBrowseMode,
  active: boolean
): string {
  if (tone === "excluded") {
    return [
      "rounded-2xl border p-2.5 text-left touch-manipulation",
      "transition-[border-color,box-shadow,background-color]",
      active
        ? [
            "border-[color-mix(in_oklab,var(--danger)_58%,var(--border))]",
            "bg-[color-mix(in_oklab,var(--danger)_14%,var(--surface))]",
            "app-light:bg-[color-mix(in_oklab,var(--danger)_10%,white)]",
            "shadow-[0_0_0_1px_color-mix(in_oklab,var(--danger)_28%,transparent)]",
          ].join(" ")
        : [
            "border-[color-mix(in_oklab,var(--danger)_42%,var(--border))]",
            "bg-[color-mix(in_oklab,var(--danger)_10%,var(--surface))]",
            "app-light:bg-[color-mix(in_oklab,var(--danger)_7%,white)]",
          ].join(" "),
    ].join(" ");
  }
  return [
    "rounded-2xl border p-2.5 text-left touch-manipulation",
    "transition-[border-color,box-shadow,background-color]",
    active
      ? [
          "border-[color-mix(in_oklab,var(--green-text)_55%,var(--border))]",
          "bg-[color-mix(in_oklab,var(--green-bg)_78%,var(--surface))]",
          "app-light:bg-[var(--green-bg)]",
          "shadow-[0_0_0_1px_color-mix(in_oklab,var(--green-text)_28%,transparent)]",
        ].join(" ")
      : [
          "border-[color-mix(in_oklab,var(--green-text)_38%,var(--border))]",
          "bg-[color-mix(in_oklab,var(--green-bg)_70%,var(--surface))]",
          "app-light:bg-[var(--green-bg)]",
        ].join(" "),
  ].join(" ");
}

export type HomeInterestsFilterSectionProps = {
  draft: HomeInterestFilterDraft;
  onDraftChange: (next: HomeInterestFilterDraft) => void;
  /** When false, clear local search/mode UI (Preferences closed). */
  active: boolean;
};

export default function HomeInterestsFilterSection({
  draft,
  onDraftChange,
  active,
}: HomeInterestsFilterSectionProps) {
  const [infoOpen, setInfoOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [browseMode, setBrowseMode] =
    useState<PreferenceBrowseMode>("interested");
  const [search, setSearch] = useState("");
  /** True when scrollHeight exceeds the fixed viewport (show scrollbar). */
  const [listOverflows, setListOverflows] = useState(false);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const canReset = draftHasSavedPreferenceEdits(draft);

  useEffect(() => {
    if (!active) {
      setSearch("");
      setBrowseMode("interested");
      setListOverflows(false);
    }
  }, [active]);

  useEffect(() => {
    if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
  }, [search, browseMode]);

  const selectedBlocked = useMemo(() => {
    const set = new Set<string>();
    for (const t of draft.interestedTags) set.add(t);
    for (const t of draft.excludedTags) set.add(t);
    return set;
  }, [draft.interestedTags, draft.excludedTags]);

  const catalogBrowser = useBoundedTagCatalogBrowser({
    enabled: active,
    search,
    excludeTags: selectedBlocked,
  });

  const availableEntries = catalogBrowser.entries;

  /**
   * Definite height whenever the catalog is large enough that five rows
   * cannot show everything. Avoids nested height:auto scrollport failures.
   */
  const useFixedListHeight =
    availableEntries.length >= HOME_PREFS_LIST_FIXED_HEIGHT_MIN_TAGS ||
    listOverflows;

  useLayoutEffect(() => {
    if (!active) return;
    const el = listScrollRef.current;
    if (!el) {
      setListOverflows(false);
      return;
    }
    setListOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [active, availableEntries, useFixedListHeight, search, browseMode]);

  const browserAccentClass =
    browseMode === "excluded"
      ? [
          "rounded-2xl border p-2.5",
          "border-[color-mix(in_oklab,var(--danger)_38%,var(--border))]",
          "bg-[color-mix(in_oklab,var(--danger)_8%,var(--surface))]",
          "app-light:bg-[color-mix(in_oklab,var(--danger)_5%,white)]",
        ].join(" ")
      : [
          "rounded-2xl border p-2.5",
          "border-[color-mix(in_oklab,var(--green-text)_35%,var(--border))]",
          "bg-[color-mix(in_oklab,var(--green-bg)_55%,var(--surface))]",
          "app-light:bg-[color-mix(in_oklab,var(--green-bg)_70%,white)]",
        ].join(" ");

  const onPickAvailable = (tag: string) => {
    if (browseMode === "excluded") {
      onDraftChange(addExcludedTag(draft, tag));
    } else {
      onDraftChange(addInterestedTag(draft, tag));
    }
  };

  const activateBrowseMode = (mode: PreferenceBrowseMode) => {
    setBrowseMode(mode);
  };

  const onSelectedBoxKeyDown = (
    e: ReactKeyboardEvent<HTMLDivElement>,
    mode: PreferenceBrowseMode
  ) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activateBrowseMode(mode);
    }
  };

  const onRemoveChip = (
    e: ReactMouseEvent<HTMLButtonElement>,
    kind: PreferenceBrowseMode,
    tag: string
  ) => {
    e.stopPropagation();
    if (kind === "excluded") {
      onDraftChange(removeExcludedTag(draft, tag));
    } else {
      onDraftChange(removeInterestedTag(draft, tag));
    }
  };

  const renderSelectedChips = (
    kind: PreferenceBrowseMode,
    tags: string[],
    chipClass: string
  ) => {
    if (tags.length === 0) {
      return (
        <p className="text-center text-[11px] text-[var(--text)]/45">
          None selected
        </p>
      );
    }
    return (
      <div
        className={[
          "min-h-0 overflow-x-hidden overflow-y-auto overscroll-y-contain",
          "home-prefs-tag-list-scroll",
        ].join(" ")}
        style={{
          maxHeight: HOME_PREFS_SELECTED_LIST_MAX_H,
          touchAction: "pan-y",
          overscrollBehavior: "contain",
          WebkitOverflowScrolling: "touch",
        }}
        data-home-interests-selected={kind}
        data-home-interests-selected-scroll="vertical"
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight <= el.clientHeight + 1) return;
          e.stopPropagation();
        }}
      >
        <div className="flex flex-wrap content-start items-start gap-1.5 pr-0.5">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={chipClass}
              aria-label={`Remove ${formatHashtagForDisplay(tag)}`}
              data-home-interests-selected-chip={tag}
              onClick={(e) => onRemoveChip(e, kind, tag)}
            >
              <span className="max-w-[9.5rem] truncate">
                {formatHashtagForDisplay(tag)}
              </span>
              <span aria-hidden className="opacity-70">
                ×
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <section
      data-home-filters-interests="true"
      data-home-filters-preferences-pane="true"
      aria-labelledby={titleId}
      className="mx-auto w-full max-w-[min(100%,26rem)] px-1"
    >
      <div className="relative mb-3 flex items-center justify-center">
        <h3
          id={titleId}
          className="text-center text-[13px] font-semibold text-[var(--text)]"
        >
          Preferences
        </h3>
        <button
          type="button"
          className="absolute right-0 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text)]/55 hover:bg-[var(--glass-active-bg)] app-light:text-[var(--text)]/70"
          aria-label="About Filters and Preferences"
          data-home-interests-info="true"
          onClick={() => setInfoOpen(true)}
        >
          <PiInfo className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="space-y-3">
        <div
          role="button"
          tabIndex={0}
          aria-pressed={browseMode === "interested"}
          aria-label="Switch catalog to Interested"
          data-home-interests-group="interested"
          data-home-interests-selected-box="interested"
          data-home-interests-box-active={
            browseMode === "interested" ? "true" : "false"
          }
          className={selectedBoxShellClass(
            "interested",
            browseMode === "interested"
          )}
          onClick={() => activateBrowseMode("interested")}
          onKeyDown={(e) => onSelectedBoxKeyDown(e, "interested")}
        >
          <p className={groupTitleClass}>Interested in</p>
          {renderSelectedChips(
            "interested",
            draft.interestedTags,
            selectedInterestChipClass
          )}
        </div>

        <div
          role="button"
          tabIndex={0}
          aria-pressed={browseMode === "excluded"}
          aria-label="Switch catalog to Not interested"
          data-home-interests-group="excluded"
          data-home-interests-selected-box="excluded"
          data-home-interests-box-active={
            browseMode === "excluded" ? "true" : "false"
          }
          className={selectedBoxShellClass(
            "excluded",
            browseMode === "excluded"
          )}
          onClick={() => activateBrowseMode("excluded")}
          onKeyDown={(e) => onSelectedBoxKeyDown(e, "excluded")}
        >
          <p className={groupTitleClass}>Not Interested in</p>
          {renderSelectedChips(
            "excluded",
            draft.excludedTags,
            selectedExcludedChipClass
          )}
        </div>

        <div
          className={browserAccentClass}
          data-home-interests-browser="true"
          data-home-interests-browse-mode={browseMode}
          data-home-tag-catalog-source={boundedCatalogSourceToHomeAttr(
            catalogBrowser.source
          )}
        >
          <div
            className="relative min-h-0"
            data-home-interests-list-shell="true"
            data-home-interests-list-bounded={
              useFixedListHeight ? "true" : "false"
            }
            data-home-interests-list-overflows={
              listOverflows ? "true" : "false"
            }
          >
            <div
              ref={listScrollRef}
              className={[
                "min-h-0 overflow-x-hidden overscroll-y-contain",
                useFixedListHeight
                  ? "overflow-y-scroll home-prefs-tag-list-scroll"
                  : "overflow-y-auto",
              ].join(" ")}
              style={{
                maxHeight: HOME_PREFS_BROWSER_LIST_MAX_H,
                height: useFixedListHeight
                  ? HOME_PREFS_BROWSER_LIST_MAX_H
                  : "auto",
                touchAction: "pan-y",
                overscrollBehavior: "contain",
                WebkitOverflowScrolling: "touch",
              }}
              data-home-interests-available="true"
              data-home-interests-list-scroll="vertical"
              data-home-interests-available-count={String(
                availableEntries.length
              )}
              onWheel={(e) => {
                // Keep wheel/trackpad pans on this list when it overflows,
                // so the parent sheet does not steal them.
                if (!listOverflows) return;
                e.stopPropagation();
              }}
            >
              <div className="flex flex-wrap content-start items-start gap-1.5 pr-1">
                {availableEntries.map((entry) => {
                  const countLabel = formatBoundedTagUseCount(entry.useCount);
                  return (
                    <button
                      key={entry.tag}
                      type="button"
                      className={availableChipClass}
                      data-home-interests-available-tag={entry.tag}
                      data-home-interests-available-count-label={
                        countLabel != null ? countLabel : undefined
                      }
                      onClick={() => onPickAvailable(entry.tag)}
                    >
                      <span className="max-w-[9.5rem] truncate">
                        {formatHashtagForDisplay(entry.tag)}
                      </span>
                      {countLabel != null ? (
                        <span
                          className="shrink-0 tabular-nums text-[10px] text-[var(--text)]/45 app-light:text-[var(--text)]/50 app-dark:text-white/45"
                          aria-hidden
                        >
                          {countLabel}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
                {availableEntries.length === 0 ? (
                  <p className="w-full py-2 text-center text-[11px] text-[var(--text)]/45">
                    {catalogBrowser.searching
                      ? "Searching…"
                      : search.trim()
                        ? "No matching tags"
                        : "All tags selected"}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div
            className="mt-1.5 flex flex-col gap-1.5"
            data-home-interests-browser-controls="true"
          >
            <div
              className="relative min-w-0 w-full"
              data-home-interests-search="true"
            >
              <PiMagnifyingGlass
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text)]/40"
                aria-hidden
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tags"
                className={searchInputClass}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                aria-label="Search preference tags"
              />
            </div>

            <div
              role="tablist"
              aria-label="Preference selection mode"
              className={[
                "flex w-full items-center gap-1 rounded-full border p-0.5",
                "border-[var(--border)] bg-[color-mix(in_oklab,var(--surface)_55%,transparent)]",
                "app-light:bg-[color-mix(in_oklab,var(--surface)_80%,white)]",
              ].join(" ")}
              data-home-interests-mode-selector="true"
              data-home-interests-mode-pill="true"
            >
              <button
                type="button"
                role="tab"
                aria-selected={browseMode === "interested"}
                aria-label="Interested"
                className={modeLabelButtonClass(
                  browseMode === "interested",
                  "interested"
                )}
                data-home-interests-mode="interested"
                onClick={() => activateBrowseMode("interested")}
              >
                <PiCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">Interested</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={browseMode === "excluded"}
                aria-label="Not interested"
                className={modeLabelButtonClass(
                  browseMode === "excluded",
                  "excluded"
                )}
                data-home-interests-mode="excluded"
                onClick={() => activateBrowseMode("excluded")}
              >
                <PiX className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">Not interested</span>
              </button>
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          data-home-interests-utilities="true"
        >
          <label
            className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-[11px] text-[var(--text)]/80 app-light:text-[var(--text)]/85 sm:text-[12px]"
            data-home-interests-untagged="true"
          >
            <input
              type="checkbox"
              className="h-3.5 w-3.5 shrink-0 accent-[var(--brand)]"
              checked={draft.includeUntagged}
              onChange={(e) =>
                onDraftChange(setIncludeUntagged(draft, e.target.checked))
              }
            />
            <span className="min-w-0 leading-snug">
              Include posts without tags
            </span>
          </label>

          <button
            type="button"
            className={quietButtonClass}
            disabled={!canReset}
            aria-disabled={!canReset || undefined}
            data-home-interests-reset="true"
            onClick={() => {
              if (!canReset) return;
              setResetOpen(true);
            }}
          >
            Reset preferences
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        onConfirm={() => setInfoOpen(false)}
        title={HOME_INTEREST_INFO_TITLE}
        message={HOME_INTEREST_INFO_MESSAGE}
        confirmLabel="Got it"
        hideCancel
        confirmVariant="primary"
        pillButtons
        higherZIndex
      />

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          onDraftChange(clearSavedPreferenceDraft(draft));
          setResetOpen(false);
        }}
        title="Reset preferences?"
        message="This clears your Interested and Not Interested tags and restores Include posts without tags. Temporary Category filters are kept."
        confirmLabel="Reset"
        cancelLabel="Cancel"
        confirmVariant="dangerSoft"
        pillButtons
        higherZIndex
      />
    </section>
  );
}
