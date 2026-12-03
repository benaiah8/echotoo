/**
 * Filters view — Category (strict temporary tag filter, draft-only while gated).
 * Collapsed: full-width horizontal chip row.
 * Expanded: fixed 4-row inner scroller; chevron centered below the list.
 * Selected tags above; not duplicated in available catalog.
 * Uses shared bounded tag catalog (Phase 4D.5) — never scans posts.tags.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PiCaretDown, PiCaretUp } from "react-icons/pi";
import { formatHashtagForDisplay } from "../../lib/createFlowLimits";
import {
  type HomeInterestFilterDraft,
  toggleTemporaryTag,
} from "../../lib/homeInterestFilterDraft";
import {
  HOME_CATEGORY_EXPANDED_LIST_MAX_H,
  HOME_TAG_BROWSER_INITIAL_VISIBLE,
  boundedEntriesToHomeInterestChipModels,
  shouldRevealNextTagBatch,
  sliceHomeTagBrowser,
  tagListNeedsFillToScroll,
  toHomeInterestTagChipModels,
  type HomeInterestTagChipModel,
} from "../../lib/homeInterestTagCatalog";
import {
  boundedCatalogSourceToHomeAttr,
  formatBoundedTagUseCount,
} from "../../lib/boundedTagCatalog";
import { useBoundedTagCatalogBrowser } from "../../hooks/useBoundedTagCatalogBrowser";

const glassPill =
  "rounded-full border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)]";

const sectionLabelClass =
  "w-full pb-2 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text)]/42 app-light:text-[var(--text)]/75";

/**
 * Compact reference chip — selected + Social/Date must match this size.
 * h-7 / px-3 / text-[11px] / leading-none / box-border.
 */
export const HOME_FILTER_CHIP_SHELL =
  "box-border inline-flex h-7 shrink-0 max-w-[10.5rem] items-center gap-1 px-3 text-[11px] font-medium leading-none transition-[background-color,border-color] active:scale-[0.99] touch-manipulation";

const chipClass = (selected: boolean) =>
  selected
    ? [
        HOME_FILTER_CHIP_SHELL,
        "rounded-full border border-[color-mix(in_oklab,var(--brand-ink)_22%,transparent)]",
        "bg-[var(--brand)] text-[var(--brand-ink)]",
      ].join(" ")
    : `${HOME_FILTER_CHIP_SHELL} ${glassPill} text-[var(--text)] hover:bg-[var(--glass-active-bg)]`;

const chevronBelowClass = [
  "mx-auto mt-1.5 inline-flex h-7 w-8 items-center justify-center",
  "bg-transparent text-[var(--text)]/55 touch-manipulation",
  "app-light:text-[var(--text)]/65",
  "hover:text-[var(--text)]/80",
].join(" ");

export type HomeShowOnlyFilterSectionProps = {
  draft: HomeInterestFilterDraft;
  onDraftChange: (next: HomeInterestFilterDraft) => void;
  /** When false, skip catalog network (Filters sheet closed). */
  active?: boolean;
};

function CategoryChip({
  model,
  selected,
  onToggle,
  showRemove,
}: {
  model: HomeInterestTagChipModel;
  selected: boolean;
  onToggle: () => void;
  showRemove?: boolean;
}) {
  const countLabel = formatBoundedTagUseCount(model.count);
  return (
    <button
      type="button"
      className={chipClass(selected)}
      aria-pressed={selected || undefined}
      aria-label={
        showRemove
          ? `Remove ${formatHashtagForDisplay(model.tag)}`
          : undefined
      }
      data-home-category-tag={model.tag}
      data-home-category-count={countLabel != null ? countLabel : undefined}
      onClick={onToggle}
    >
      <span className="truncate">{formatHashtagForDisplay(model.tag)}</span>
      {countLabel != null ? (
        <span
          className={
            selected
              ? "shrink-0 tabular-nums text-[10px] opacity-70"
              : "shrink-0 tabular-nums text-[10px] text-[var(--text)]/45 app-light:text-[var(--text)]/50 app-dark:text-white/45"
          }
          aria-hidden
        >
          {countLabel}
        </span>
      ) : null}
      {showRemove ? (
        <span aria-hidden className="opacity-70">
          ×
        </span>
      ) : null}
    </button>
  );
}

export default function HomeShowOnlyFilterSection({
  draft,
  onDraftChange,
  active = true,
}: HomeShowOnlyFilterSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(
    HOME_TAG_BROWSER_INITIAL_VISIBLE
  );
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const visibleCountRef = useRef(visibleCount);
  visibleCountRef.current = visibleCount;

  const selectedSet = useMemo(
    () => new Set(draft.temporaryTags),
    [draft.temporaryTags]
  );

  const catalogBrowser = useBoundedTagCatalogBrowser({
    enabled: active,
    search: "",
    excludeTags: selectedSet,
  });

  const availableEntries = catalogBrowser.entries;
  const catalogSourceAttr = boundedCatalogSourceToHomeAttr(
    catalogBrowser.source
  );

  const collapsedChips = useMemo(
    () => boundedEntriesToHomeInterestChipModels(availableEntries),
    [availableEntries]
  );

  const availableTags = useMemo(
    () => availableEntries.map((e) => e.tag),
    [availableEntries]
  );

  const expandedSlice = useMemo(
    () => sliceHomeTagBrowser(availableTags, visibleCount),
    [availableTags, visibleCount]
  );

  const expandedChips = useMemo(
    () =>
      toHomeInterestTagChipModels(
        expandedSlice.visible,
        catalogBrowser.countByTag
      ),
    [expandedSlice.visible, catalogBrowser.countByTag]
  );

  const selectedChips = useMemo(
    () =>
      toHomeInterestTagChipModels(
        draft.temporaryTags,
        catalogBrowser.countByTag
      ),
    [draft.temporaryTags, catalogBrowser.countByTag]
  );

  const hasMoreRef = useRef(expandedSlice.hasMore);
  const nextCountRef = useRef(expandedSlice.nextCount);
  hasMoreRef.current = expandedSlice.hasMore;
  nextCountRef.current = expandedSlice.nextCount;

  const setExpandedSafe = (next: boolean) => {
    setExpanded(next);
    if (next) {
      setVisibleCount(HOME_TAG_BROWSER_INITIAL_VISIBLE);
      if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
    }
  };

  // Auto-fill when more tags exist but the box is not yet scrollable.
  useLayoutEffect(() => {
    if (!expanded) return;
    const el = listScrollRef.current;
    if (!el) return;
    if (
      !tagListNeedsFillToScroll({
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        hasMore: hasMoreRef.current,
      })
    ) {
      return;
    }
    const next = nextCountRef.current;
    if (next <= visibleCountRef.current) return;
    setVisibleCount(next);
  }, [expanded, visibleCount, availableTags.length, expandedSlice.visible.length]);

  useEffect(() => {
    if (!expanded) return;
    const el = listScrollRef.current;
    if (!el) return;

    const onScroll = () => {
      if (
        !shouldRevealNextTagBatch({
          scrollTop: el.scrollTop,
          clientHeight: el.clientHeight,
          scrollHeight: el.scrollHeight,
          hasMore: hasMoreRef.current,
        })
      ) {
        return;
      }
      const next = nextCountRef.current;
      if (next <= visibleCountRef.current) return;
      setVisibleCount(next);
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [expanded]);

  return (
    <section
      data-home-filters-show-only="true"
      data-home-filters-category="true"
      data-home-category-expanded={expanded ? "true" : "false"}
      aria-labelledby="home-filters-category-heading"
      className="w-full min-w-0 px-3"
    >
      <h3 id="home-filters-category-heading" className={sectionLabelClass}>
        Category
      </h3>

      {selectedChips.length > 0 ? (
        <div
          className="mb-2 flex flex-wrap gap-1.5"
          data-home-category-selected="true"
        >
          {selectedChips.map((model) => (
            <CategoryChip
              key={model.tag}
              model={model}
              selected
              showRemove
              onToggle={() => onDraftChange(toggleTemporaryTag(draft, model.tag))}
            />
          ))}
        </div>
      ) : null}

      {expanded ? (
        <div
          ref={listScrollRef}
          className={[
            "w-full min-w-0 overflow-y-auto overflow-x-hidden overscroll-y-contain scroll-hide",
            "rounded-xl border border-[color-mix(in_oklab,var(--border)_55%,transparent)]",
            "bg-[color-mix(in_oklab,var(--surface)_40%,transparent)] p-1.5",
          ].join(" ")}
          style={{
            maxHeight: HOME_CATEGORY_EXPANDED_LIST_MAX_H,
            touchAction: "pan-y",
            overscrollBehavior: "contain",
          }}
          data-home-category-expanded-panel="true"
          data-home-category-list-scroll="vertical"
          data-home-category-chips="true"
          data-home-tag-catalog-source={catalogSourceAttr}
        >
          <div className="flex flex-wrap content-start items-start gap-1.5">
            {expandedChips.map((model) => (
              <CategoryChip
                key={model.tag}
                model={model}
                selected={false}
                onToggle={() =>
                  onDraftChange(toggleTemporaryTag(draft, model.tag))
                }
              />
            ))}
          </div>
        </div>
      ) : (
        <div
          className="w-full min-w-0 overflow-x-auto overflow-y-hidden overscroll-x-contain scroll-hide"
          data-home-category-chips="true"
          data-home-category-scroll="horizontal"
          data-home-tag-catalog-source={catalogSourceAttr}
          style={{ touchAction: "pan-x" }}
        >
          <div className="flex w-max flex-nowrap items-center gap-1.5 pl-0.5 pr-1">
            {collapsedChips.map((model) => (
              <CategoryChip
                key={model.tag}
                model={model}
                selected={false}
                onToggle={() =>
                  onDraftChange(toggleTemporaryTag(draft, model.tag))
                }
              />
            ))}
          </div>
        </div>
      )}

      <div
        className="flex justify-center"
        data-home-category-control-row="true"
      >
        <button
          type="button"
          className={chevronBelowClass}
          aria-label={expanded ? "Collapse categories" : "Expand categories"}
          aria-expanded={expanded}
          data-home-category-chevron="true"
          onClick={() => setExpandedSafe(!expanded)}
        >
          {expanded ? (
            <PiCaretUp className="h-4 w-4" aria-hidden />
          ) : (
            <PiCaretDown className="h-4 w-4" aria-hidden />
          )}
        </button>
      </div>
    </section>
  );
}
