/**
 * Compact People category nav — Discover | Duo | Groups.
 * No Back control; global BottomTab owns app navigation.
 * Content-sized pill; short Home-token top fade (blur only on the capsule).
 */
import { useEffect, useState } from "react";
import type { IconType } from "react-icons";
import {
  PiCompassBold,
  PiInfo,
  PiLockSimpleBold,
  PiMagnifyingGlassBold,
  PiSlidersHorizontal,
  PiUsersBold,
  PiUsersThreeBold,
  PiXBold,
} from "react-icons/pi";
import { PEOPLE_SEARCH_DEBOUNCE_MS } from "../../lib/people/peopleSearchFilter";
import PeopleDateClearButton from "../../components/people/PeopleDateClearButton";
import {
  PEOPLE_FLAT_DESTINATION_ORDER,
  type PeopleFlatDestination,
} from "./peopleShellLayout";
import type { PeopleGroupsPillState } from "./PeopleFluidNav";
import { peopleUiCopy } from "./peopleUiCopy";
import {
  PEOPLE_FEED_TOP_FADE_BELOW_SAFE_PX,
  PEOPLE_FEED_TOP_NAV_H_PX,
  PEOPLE_FEED_TOP_NAV_PILL_MAX_W_PX,
  peopleFeedTopNavOffset,
} from "../../lib/people/peopleFeedLayout";
export type PeopleFeedTopNavProps = {
  activeDestination: PeopleFlatDestination;
  discoverEnabled: boolean;
  groupsPillState?: PeopleGroupsPillState;
  /**
   * Duo-modern scroll-under marker (overlay still passes this).
   * Full-bleed fade is paint-only for all tabs — no outside-pill blur.
   */
  frostedScrollThrough?: boolean;
  onSelectDuo: () => void;
  onSelectDiscover: () => void;
  onSelectGroups: () => void;
  /** Optional Discover help — icon-only; never auto-opens. */
  onDiscoverInfo?: () => void;
  /** Committed creator search. Plans ignores this on the server. */
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  filterActive?: boolean;
  /** Today ignores the date sheet. */
  filterLocked?: boolean;
  onOpenFilter?: () => void;
  /** Duo date clear. Omitted when no date restriction is active. */
  onClearDate?: () => void;
};

const slotButtonClass = [
  "pointer-events-auto relative inline-flex h-10 w-10 shrink-0 items-center justify-center",
  "rounded-full bg-[#000000] text-white",
  "app-dark:bg-[#000000] app-dark:text-white",
  "app-light:bg-[#FFFFFF] app-light:text-[#000000]",
  "border border-black/20 app-light:border-black/25 app-dark:border-white/20",
  "shadow-[0_1px_2px_rgba(0,0,0,0.12)] app-dark:shadow-[0_1px_2px_rgba(0,0,0,0.28)]",
  "before:absolute before:-inset-0.5 before:content-['']",
  "touch-manipulation transition active:scale-[0.97]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
  "focus-visible:outline-[var(--brand)]",
].join(" ");

const slotIconClass = "block h-[18px] w-[18px] shrink-0";

const LABEL: Record<PeopleFlatDestination, string> = {
  discover: peopleUiCopy.scopeDiscover,
  duo: peopleUiCopy.shellDuo,
  groups: peopleUiCopy.shellGroups,
};

const DEST_ICON: Record<PeopleFlatDestination, IconType> = {
  discover: PiCompassBold,
  duo: PiUsersBold,
  groups: PiUsersThreeBold,
};

export default function PeopleFeedTopNav({
  activeDestination,
  discoverEnabled,
  groupsPillState = "inactive",
  frostedScrollThrough = false,
  onSelectDuo,
  onSelectDiscover,
  onSelectGroups,
  onDiscoverInfo,
  searchQuery = "",
  onSearchQueryChange,
  filterActive = false,
  filterLocked = false,
  onOpenFilter,
  onClearDate,
}: PeopleFeedTopNavProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [draft, setDraft] = useState(searchQuery);

  useEffect(() => {
    if (!searchOpen) setDraft(searchQuery);
  }, [searchOpen, searchQuery]);

  useEffect(() => {
    if (!searchOpen || !onSearchQueryChange) return;
    const timer = window.setTimeout(() => {
      if (draft.trim() !== searchQuery.trim()) onSearchQueryChange(draft);
    }, PEOPLE_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, onSearchQueryChange, searchOpen, searchQuery]);
  const select = (id: PeopleFlatDestination) => {
    if (id === "duo") onSelectDuo();
    else if (id === "discover") onSelectDiscover();
    else onSelectGroups();
  };

  /** Notch/nav band only — Home browse fade height class; no first-card overhang. */
  const fadeHeight = `calc(var(--safe-area-top-layout, 0px) + ${PEOPLE_FEED_TOP_FADE_BELOW_SAFE_PX}px)`;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-[32]"
      data-people-feed-top-chrome="true"
    >
      {/* Paint-only fade — capsule owns glass blur. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0"
        style={{
          height: fadeHeight,
          background: "var(--gradient-from-top)",
        }}
        aria-hidden
        data-people-feed-top-fade="true"
        data-people-feed-top-fade-soft="true"
        data-people-feed-top-fade-frost={
          frostedScrollThrough ? "true" : undefined
        }
      />
      <nav
        className="pointer-events-none relative flex justify-center px-[var(--people-feed-gutter,var(--gutter))]"
        style={{
          top: peopleFeedTopNavOffset(),
          height: `var(--people-feed-top-nav-h, ${PEOPLE_FEED_TOP_NAV_H_PX}px)`,
        }}
        data-people-feed-top-nav="true"
        data-people-search-open={searchOpen ? "true" : "false"}
        aria-label="People categories"
      >
        <div
          className={[
            "pointer-events-auto flex h-12 min-w-0 max-w-full items-center justify-center",
            "gap-1.5 max-[360px]:gap-1",
            "rounded-full p-1",
            searchOpen ? "w-full" : "w-fit",
            "bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur)]",
            "[-webkit-backdrop-filter:blur(var(--glass-blur))]",
            "shadow-[0_0_0_2px_var(--bottom-tab-pill-ring)]",
          ].join(" ")}
          style={{
            maxWidth: `min(${PEOPLE_FEED_TOP_NAV_PILL_MAX_W_PX}px, 100%)`,
          }}
          data-people-feed-top-nav-pill="true"
          data-people-feed-top-nav-compact="true"
          data-people-unified-header="true"
          data-ios-frost=""
        >
        {searchOpen ? (
          <form
            className="flex h-10 min-w-0 flex-1 items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 text-[var(--text)]"
            data-people-search-input="true"
            onSubmit={(event) => {
              event.preventDefault();
              onSearchQueryChange?.(draft);
            }}
          >
            <PiMagnifyingGlassBold className="h-4 w-4 shrink-0 opacity-80" aria-hidden />
            <input
              autoFocus
              value={draft}
              enterKeyHint="search"
              autoComplete="off"
              onChange={(event) => setDraft(event.target.value)}
              placeholder={peopleUiCopy.peopleSearchPlaceholder}
              aria-label={peopleUiCopy.peopleSearchAria}
              className="min-w-0 flex-1 bg-transparent text-[16px] leading-none text-[var(--text)] outline-none placeholder:text-[var(--text)]/45"
            />
            {draft ? (
              <button
                type="button"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                aria-label={peopleUiCopy.peopleSearchClear}
                data-people-search-clear="true"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setDraft("");
                  onSearchQueryChange?.("");
                }}
              >
                <PiXBold className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </form>
        ) : (
            <button
              type="button"
              className={slotButtonClass}
              data-people-header-accent="search"
              aria-label={peopleUiCopy.peopleSearchAria}
              data-people-search-button="true"
              data-people-search-active={searchQuery.trim() ? "true" : "false"}
              onClick={() => setSearchOpen(true)}
            >
              <PiMagnifyingGlassBold className={slotIconClass} aria-hidden />
            </button>
        )}
        {searchOpen ? null : (
        <div
          className="flex min-w-0 items-center gap-0.5 px-1 max-[360px]:gap-0 max-[360px]:px-0.5"
          data-people-header-destinations="true"
        >
          {PEOPLE_FLAT_DESTINATION_ORDER.map((id) => {
            const active = activeDestination === id;
            const locked = id === "discover" && !discoverEnabled;
            const groupsYours =
              id === "groups" && groupsPillState === "yours" && active;
            const Icon = DEST_ICON[id];
            return (
              <div
                key={id}
                className={
                  id === "discover"
                    ? "relative inline-flex shrink-0 items-center"
                    : "inline-flex shrink-0 items-center"
                }
                data-people-feed-dest-cluster={id}
              >
                <button
                  type="button"
                  onClick={() => select(id)}
                  aria-current={active ? "page" : undefined}
                  aria-label={LABEL[id]}
                  data-people-feed-dest={id}
                  data-people-feed-dest-active={active ? "true" : "false"}
                  data-people-duo-dest={id === "duo" ? "true" : undefined}
                  className={[
                    "relative inline-flex h-7 min-h-[28px] shrink-0 items-center justify-center",
                    "gap-0.5 max-[360px]:gap-0.5",
                    "rounded-full px-2 max-[360px]:px-1.5",
                    "text-[12px] max-[360px]:text-[11px] font-semibold leading-none tracking-tight",
                    "touch-manipulation transition-colors motion-reduce:transition-none",
                    "whitespace-nowrap",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
                    "focus-visible:outline-[var(--brand)]",
                    active
                      ? groupsYours
                        ? "bg-[rgb(34,197,94)] text-white"
                        : "bg-[var(--brand)] text-[var(--brand-ink)]"
                      : id === "duo"
                        ? "bg-transparent text-[var(--text)]/80"
                        : "bg-transparent text-[var(--text)]/72",
                  ].join(" ")}
                >
                  {locked ? (
                    <PiLockSimpleBold
                      className="h-3 w-3 shrink-0 opacity-70 max-[360px]:hidden"
                      aria-hidden
                    />
                  ) : (
                    <Icon
                      className="h-3 w-3 shrink-0 opacity-90 max-[360px]:hidden"
                      aria-hidden
                      data-people-feed-dest-icon={id}
                    />
                  )}
                  <span className="whitespace-nowrap">{LABEL[id]}</span>
                </button>
                {id === "discover" && onDiscoverInfo ? (
                  <button
                    type="button"
                    onClick={active ? onDiscoverInfo : undefined}
                    aria-label={peopleUiCopy.discoverInfoAria}
                    title={active ? peopleUiCopy.discoverInfoAria : undefined}
                    aria-hidden={active ? undefined : true}
                    tabIndex={active ? 0 : -1}
                    disabled={!active}
                    data-people-discover-info="true"
                    className={[
                      "absolute bottom-0 right-1.5 z-[3] translate-y-1/2",
                      "inline-flex h-4 w-4 items-center justify-center rounded-full",
                      "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-sm",
                      "touch-manipulation transition active:scale-[0.97]",
                      "before:absolute before:-inset-1 before:content-['']",
                      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
                      "focus-visible:outline-[var(--brand)]",
                      active ? "" : "invisible pointer-events-none",
                    ].join(" ")}
                  >
                    <PiInfo className="h-2.5 w-2.5" aria-hidden />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
        )}
        {searchOpen ? (
          <button
            type="button"
            className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e11d48] text-white before:absolute before:-inset-0.5 before:content-['']"
            aria-label={peopleUiCopy.peopleSearchClose}
            data-people-search-close="true"
            onClick={() => setSearchOpen(false)}
          >
            <PiXBold className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
        {onClearDate ? (
          <PeopleDateClearButton size="nav" onClick={onClearDate} />
        ) : null}
        <button
          type="button"
          className={slotButtonClass}
          data-people-header-accent="filter"
          aria-label={
            filterLocked
              ? peopleUiCopy.peopleFilterTodayFixed
              : peopleUiCopy.peopleFilterAria
          }
          aria-pressed={filterActive}
          aria-disabled={filterLocked || undefined}
          data-people-filter-button="true"
          data-people-filter-active={filterActive ? "true" : "false"}
          data-people-filter-locked={filterLocked ? "true" : "false"}
          onClick={() => {
            if (filterLocked) return;
            onOpenFilter?.();
          }}
        >
          <PiSlidersHorizontal className={slotIconClass} aria-hidden />
          {filterActive ? (
            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--brand)]" aria-hidden />
          ) : null}
        </button>
        </div>
      </nav>
    </div>
  );
}
