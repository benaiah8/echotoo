/**
 * Phase 4F.7 — First-time Interest Discovery onboarding UI.
 * Matches Home Preferences visual language (Interested + Not Interested).
 * Draft selection only; parent owns RPC save/completion.
 * No navigation, no Supabase, no create-tag flows.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { PiMagnifyingGlass } from "react-icons/pi";
import { formatHashtagForDisplay } from "../../lib/createFlowLimits";
import type { InterestPreferences } from "../../lib/interestPreferences";
import {
  INTEREST_DISCOVERY_ONBOARDING_SUBTITLE,
  INTEREST_DISCOVERY_ONBOARDING_TITLE,
  type InterestOnboardingSelection,
} from "../../lib/interestDiscoveryOnboarding";
import {
  EMPTY_HOME_INTEREST_FILTER_DRAFT,
  addExcludedTag,
  addInterestedTag,
  removeExcludedTag,
  removeInterestedTag,
  type HomeInterestFilterDraft,
} from "../../lib/homeInterestFilterDraft";
import { HOME_PREFS_BROWSER_LIST_MAX_H } from "../../lib/homeInterestTagCatalog";
import { useBoundedTagCatalogBrowser } from "../../hooks/useBoundedTagCatalogBrowser";

/** Same threshold as Home Preferences tag browser (fixed scroll height). */
const ONBOARDING_PREFS_LIST_FIXED_HEIGHT_MIN_TAGS = 12;

export type InterestDiscoveryOnboardingProps = {
  /** Successfully loaded prefs (may be defaults). Null while failed/unavailable. */
  preferences: InterestPreferences | null;
  /** Parent is loading preferences. */
  loading?: boolean;
  /** Parent is persisting Continue/Skip. */
  saving?: boolean;
  /** Parent-visible error (load or save). */
  error?: string | null;
  onContinue: (selection: InterestOnboardingSelection) => void;
  onSkip: () => void;
  /** Optional retry when preference load failed. */
  onRetryLoad?: () => void;
};

type PreferenceBrowseMode = "interested" | "excluded";

/** Mirror Home Preferences chip / panel classes (do not import Home Filters UI). */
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

const availableChipClass = `${glassPill} ${chipShell} text-[var(--text)] hover:bg-[var(--glass-active-bg)]`;

const searchInputClass = [
  "h-10 w-full rounded-full border-2 border-amber-400/55",
  "bg-[var(--surface)]/70 pl-9 pr-3 text-[16px] text-[var(--text)]",
  "placeholder:text-[var(--text)]/55",
  "app-light:border-amber-500/60 app-light:bg-[var(--surface)]/90",
  "app-dark:border-amber-400/50",
  "focus-visible:border-amber-400 focus-visible:outline focus-visible:outline-2",
  "focus-visible:outline-offset-1 focus-visible:outline-amber-400/40",
].join(" ");

const footerPrimaryBtn =
  "flex h-11 min-h-11 min-w-0 flex-1 items-center justify-center rounded-full bg-amber-400/90 px-3 text-[13px] font-semibold text-neutral-900 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 sm:text-[14px]";

const footerSecondaryBtn =
  "flex h-11 min-h-11 min-w-0 flex-1 items-center justify-center rounded-full border border-[var(--border)]/80 bg-transparent px-3 text-[13px] font-semibold text-[var(--text)]/80 transition active:scale-[0.99] hover:bg-[var(--text)]/5 disabled:cursor-not-allowed disabled:opacity-45 sm:text-[14px]";

const primaryBtn =
  "flex h-11 min-h-11 w-full items-center justify-center rounded-full bg-amber-400/90 px-4 text-[14px] font-semibold text-neutral-900 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45";

const secondaryBtn =
  "flex h-11 min-h-11 w-full items-center justify-center rounded-full border border-[var(--border)]/80 bg-transparent px-4 text-[14px] font-semibold text-[var(--text)]/75 transition active:scale-[0.99] hover:bg-[var(--text)]/5 disabled:cursor-not-allowed disabled:opacity-45";

const modeLabelButtonClass = (active: boolean, tone: PreferenceBrowseMode) => {
  const base = [
    "inline-flex h-9 min-h-9 min-w-0 flex-1 items-center justify-center rounded-full px-2",
    "text-[12px] font-semibold touch-manipulation transition",
    "border",
  ].join(" ");
  if (tone === "excluded") {
    return [
      base,
      active
        ? [
            "border-[color-mix(in_oklab,var(--danger)_55%,var(--border))]",
            "bg-[color-mix(in_oklab,var(--danger)_18%,var(--surface))]",
            "text-[var(--danger)]",
            "app-light:bg-[color-mix(in_oklab,var(--danger)_10%,white)]",
          ].join(" ")
        : "border-[var(--border)]/70 bg-transparent text-[var(--text)]/60",
    ].join(" ");
  }
  return [
    base,
    active
      ? [
          "border-[color-mix(in_oklab,var(--green-text)_50%,var(--border))]",
          "bg-[color-mix(in_oklab,var(--green-bg)_80%,var(--surface))]",
          "text-[var(--green-text)]",
          "app-light:bg-[var(--green-bg)]",
        ].join(" ")
      : "border-[var(--border)]/70 bg-transparent text-[var(--text)]/60",
  ].join(" ");
};

function panelShellClass(
  tone: PreferenceBrowseMode,
  active: boolean
): string {
  if (tone === "excluded") {
    return [
      "w-full rounded-2xl border p-2.5 text-left transition",
      "border-[color-mix(in_oklab,var(--danger)_42%,var(--border))]",
      "bg-[color-mix(in_oklab,var(--danger)_10%,var(--surface))]",
      "app-light:bg-[color-mix(in_oklab,var(--danger)_7%,white)]",
      active
        ? "ring-2 ring-[color-mix(in_oklab,var(--danger)_45%,transparent)]"
        : "ring-0",
    ].join(" ");
  }
  return [
    "w-full rounded-2xl border p-2.5 text-left transition",
    "border-[color-mix(in_oklab,var(--green-text)_38%,var(--border))]",
    "bg-[color-mix(in_oklab,var(--green-bg)_70%,var(--surface))]",
    "app-light:bg-[var(--green-bg)]",
    active
      ? "ring-2 ring-[color-mix(in_oklab,var(--green-text)_40%,transparent)]"
      : "ring-0",
  ].join(" ");
}

export default function InterestDiscoveryOnboarding({
  preferences,
  loading = false,
  saving = false,
  error = null,
  onContinue,
  onSkip,
  onRetryLoad,
}: InterestDiscoveryOnboardingProps) {
  const [search, setSearch] = useState("");
  const [browseMode, setBrowseMode] =
    useState<PreferenceBrowseMode>("interested");
  const [draft, setDraft] = useState<HomeInterestFilterDraft>(
    EMPTY_HOME_INTEREST_FILTER_DRAFT
  );
  const [listOverflows, setListOverflows] = useState(false);
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  const selectedBlocked = useMemo(() => {
    const set = new Set<string>();
    for (const t of draft.interestedTags) set.add(t);
    for (const t of draft.excludedTags) set.add(t);
    return set;
  }, [draft.interestedTags, draft.excludedTags]);

  const catalogEnabled = !loading && preferences != null;

  const catalog = useBoundedTagCatalogBrowser({
    enabled: catalogEnabled,
    search,
    excludeTags: selectedBlocked,
  });

  const availableEntries = catalog.entries;
  const useFixedListHeight =
    availableEntries.length >= ONBOARDING_PREFS_LIST_FIXED_HEIGHT_MIN_TAGS ||
    listOverflows;

  useLayoutEffect(() => {
    if (!catalogEnabled) return;
    const el = listScrollRef.current;
    if (!el) {
      setListOverflows(false);
      return;
    }
    setListOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [catalogEnabled, availableEntries, useFixedListHeight, search, browseMode]);

  const busy = loading || saving;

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
    if (busy) return;
    setDraft((prev) =>
      browseMode === "excluded"
        ? addExcludedTag(prev, tag)
        : addInterestedTag(prev, tag)
    );
  };

  const activateMode = (mode: PreferenceBrowseMode) => {
    if (busy) return;
    setBrowseMode(mode);
  };

  const handleContinue = () => {
    if (busy) return;
    onContinue({
      interestedTags: draft.interestedTags,
      excludedTags: draft.excludedTags,
    });
  };

  const handleSkip = () => {
    if (busy) return;
    onSkip();
  };

  return (
    <div
      className="box-border flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]"
      data-interest-discovery-onboarding="true"
      data-interest-discovery-onboarding-ui="4f7"
      role="main"
      aria-labelledby="interest-discovery-onboarding-title"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[min(100%,26rem)] flex-1 flex-col px-4 pt-3">
        {loading ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-3 py-10"
            role="status"
            data-interest-onboarding-loading="true"
          >
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--brand)] border-t-transparent" />
            <p className="text-[13px] text-[var(--text)]/55">Loading topics…</p>
          </div>
        ) : preferences == null ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-3 py-10 text-center"
            role="alert"
            data-interest-onboarding-load-error="true"
          >
            <p className="text-[14px] font-medium text-[var(--text)]">
              Couldn’t load your preferences
            </p>
            <p className="max-w-xs text-[12px] text-[var(--text)]/60">
              {error?.trim() || "Something went wrong. You can retry or skip."}
            </p>
            <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
              {onRetryLoad ? (
                <button
                  type="button"
                  className={primaryBtn}
                  data-interest-onboarding-retry="true"
                  onClick={onRetryLoad}
                >
                  Retry
                </button>
              ) : null}
              <button
                type="button"
                className={secondaryBtn}
                data-interest-onboarding-skip="true"
                onClick={handleSkip}
                disabled={saving}
              >
                Skip for now
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
              data-interest-onboarding-scroll="true"
            >
              {/* Vertically balance content in usable space; scroll when tall. */}
              <div className="flex min-h-full flex-col justify-center gap-2.5 py-2">
                <header className="shrink-0 text-center">
                  <h1
                    id="interest-discovery-onboarding-title"
                    className="text-[20px] font-semibold leading-snug tracking-tight text-[var(--text)]"
                  >
                    {INTEREST_DISCOVERY_ONBOARDING_TITLE}
                  </h1>
                  <p className="mt-1 text-[12px] leading-snug text-[var(--text)]/60">
                    {INTEREST_DISCOVERY_ONBOARDING_SUBTITLE}
                  </p>
                </header>

                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={browseMode === "interested"}
                  aria-label="Switch to Interested mode"
                  data-interest-onboarding-group="interested"
                  data-interest-onboarding-panel-active={
                    browseMode === "interested" ? "true" : "false"
                  }
                  className={panelShellClass(
                    "interested",
                    browseMode === "interested"
                  )}
                  onClick={() => activateMode("interested")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      activateMode("interested");
                    }
                  }}
                >
                  <p className={groupTitleClass}>Interested in</p>
                  {draft.interestedTags.length > 0 ? (
                    <div
                      className="flex flex-wrap gap-1.5"
                      data-interest-onboarding-selected="interested"
                    >
                      {draft.interestedTags.map((tag) => (
                        <button
                          key={`int-${tag}`}
                          type="button"
                          className={selectedInterestChipClass}
                          aria-label={`Remove ${formatHashtagForDisplay(tag)}`}
                          data-interest-onboarding-selected-tag={tag}
                          data-interest-onboarding-selected-kind="interested"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDraft((prev) => removeInterestedTag(prev, tag));
                          }}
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
                  ) : (
                    <p className="text-center text-[11px] text-[var(--text)]/45">
                      None selected
                    </p>
                  )}
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={browseMode === "excluded"}
                  aria-label="Switch to Not Interested mode"
                  data-interest-onboarding-group="excluded"
                  data-interest-onboarding-panel-active={
                    browseMode === "excluded" ? "true" : "false"
                  }
                  className={panelShellClass(
                    "excluded",
                    browseMode === "excluded"
                  )}
                  onClick={() => activateMode("excluded")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      activateMode("excluded");
                    }
                  }}
                >
                  <p className={groupTitleClass}>Not Interested in</p>
                  {draft.excludedTags.length > 0 ? (
                    <div
                      className="flex flex-wrap gap-1.5"
                      data-interest-onboarding-selected="excluded"
                    >
                      {draft.excludedTags.map((tag) => (
                        <button
                          key={`exc-${tag}`}
                          type="button"
                          className={selectedExcludedChipClass}
                          aria-label={`Remove ${formatHashtagForDisplay(tag)}`}
                          data-interest-onboarding-selected-tag={tag}
                          data-interest-onboarding-selected-kind="excluded"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDraft((prev) => removeExcludedTag(prev, tag));
                          }}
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
                  ) : (
                    <p className="text-center text-[11px] text-[var(--text)]/45">
                      None selected
                    </p>
                  )}
                </div>

                <div
                  className={browserAccentClass}
                  data-interest-onboarding-browser="true"
                  data-interest-onboarding-browse-mode={browseMode}
                  data-interest-onboarding-catalog-source={catalog.source}
                >
                  <div
                    className="relative min-h-0"
                    data-interest-onboarding-suggestions="true"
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
                    >
                      <div className="flex flex-wrap content-start items-start gap-1.5 pr-1">
                        {catalog.loadingPopular &&
                        availableEntries.length === 0 ? (
                          <p className="w-full py-2 text-center text-[11px] text-[var(--text)]/45">
                            Loading popular topics…
                          </p>
                        ) : availableEntries.length === 0 ? (
                          <p className="w-full py-2 text-center text-[11px] text-[var(--text)]/45">
                            {catalog.searching
                              ? "Searching…"
                              : search.trim()
                                ? "No matching tags"
                                : "All tags selected"}
                          </p>
                        ) : (
                          availableEntries.map((entry) => (
                            <button
                              key={entry.tag}
                              type="button"
                              className={availableChipClass}
                              disabled={busy}
                              data-interest-onboarding-tag={entry.tag}
                              onClick={() => onPickAvailable(entry.tag)}
                            >
                              <span className="max-w-[9.5rem] truncate">
                                {formatHashtagForDisplay(entry.tag)}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className="mt-2 space-y-2"
                    data-interest-onboarding-browser-controls="true"
                  >
                    <div
                      className="relative min-w-0"
                      data-interest-onboarding-search="true"
                    >
                      <PiMagnifyingGlass
                        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-600/70 app-dark:text-amber-300/70"
                        aria-hidden
                      />
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search tags"
                        className={searchInputClass}
                        style={{ fontSize: 16 }}
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="search"
                        disabled={busy}
                        aria-label="Search preference tags"
                      />
                    </div>

                    <div
                      role="tablist"
                      aria-label="Preference selection mode"
                      className="flex w-full gap-2"
                      data-interest-onboarding-mode-selector="true"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={browseMode === "interested"}
                        className={modeLabelButtonClass(
                          browseMode === "interested",
                          "interested"
                        )}
                        data-interest-onboarding-mode="interested"
                        disabled={busy}
                        onClick={() => activateMode("interested")}
                      >
                        Interested
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={browseMode === "excluded"}
                        className={modeLabelButtonClass(
                          browseMode === "excluded",
                          "excluded"
                        )}
                        data-interest-onboarding-mode="excluded"
                        disabled={busy}
                        onClick={() => activateMode("excluded")}
                      >
                        Not Interested
                      </button>
                    </div>
                  </div>
                </div>

                {error ? (
                  <p
                    className="text-center text-[11px] text-amber-700/90 app-dark:text-amber-300/90"
                    role="alert"
                    data-interest-onboarding-error="true"
                  >
                    {error}
                  </p>
                ) : null}
              </div>
            </div>

            <footer
              className="shrink-0 border-t border-[var(--border)]/40 pt-3"
              data-interest-onboarding-footer="true"
              style={{
                // --safe-area-bottom-layout already includes env(safe-area-inset-bottom)
                // plus Android/iOS extras — do not add inset again.
                paddingBottom:
                  "calc(0.75rem + var(--safe-area-bottom-layout, env(safe-area-inset-bottom, 0px)))",
              }}
            >
              <div
                className="flex w-full items-stretch gap-2.5"
                data-interest-onboarding-footer-row="true"
              >
                <button
                  type="button"
                  className={footerSecondaryBtn}
                  disabled={busy}
                  data-interest-onboarding-skip="true"
                  onClick={handleSkip}
                >
                  Skip for now
                </button>
                <button
                  type="button"
                  className={footerPrimaryBtn}
                  disabled={busy}
                  data-interest-onboarding-continue="true"
                  onClick={handleContinue}
                >
                  {saving ? "Saving…" : "Continue"}
                </button>
              </div>
              <p className="mt-2 text-center text-[11px] text-[var(--text)]/45">
                You can change this later in Filters & Preferences.
              </p>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
