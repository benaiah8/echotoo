import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { PiCaretDown, PiCheckCircleFill, PiCrosshair, PiInfo, PiMagnifyingGlass, PiMapPinFill, PiRuler, PiX } from "react-icons/pi";
import BottomDrawer from "../ui/BottomDrawer";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import {
  commitDiscoverySelection,
  currentLocationFailureMessage,
  requestForegroundDiscovery,
  discoverySourceDescription,
  draftFromDiscoveryState,
  formatDiscoveryDistance,
  searchDiscoveryCities,
  DISCOVERY_SEARCH_DEBOUNCE_MS,
  type DiscoveryCityChoice,
  type DiscoverySelectionDraft,
} from "../../lib/discoveryLocationSelector";
import {
  getDiscoveryLocationState,
  subscribeDiscoveryLocation,
} from "../../lib/discoveryLocation";
import { presentDiscoveryLocationSaveNotice } from "../../lib/discoveryLocationSaveNotice";
import { closeDiscoveryLocationSheet } from "../../lib/discoveryLocationSheet";
import {
  deviceReadAllowed,
  saveProfileLocation,
  suggestShowOnProfile,
} from "../../lib/profileLocation";
import { decideFiltersHandleDrag } from "../../lib/homeFiltersHandleDrag";
import { acquirePullToRefreshBlock } from "../../lib/pullToRefreshBlock";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import {
  DISMISS_EXIT_MS,
  homeFiltersSheetSurfaceClass,
} from "../home/HomeFiltersOverlay";
import { DISCOVERY_RADIUS_ACCENT, DiscoveryRadiusArc } from "./DiscoveryRadiusArc";

function focusSearchWithoutScroll(el: HTMLInputElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

function isDiscoveryLocationInfoTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("[data-discovery-location-info='true']") != null
  );
}

function summaryCountry(
  countryCode: string | null | undefined,
  countryName: string | null | undefined,
  inherited: boolean
): string {
  if (countryName && countryName.trim()) return countryName;
  if (countryCode === "US") return "United States of America";
  if (countryCode === "MX") return "Mexico";
  if (countryCode === "ET" || inherited) return "Ethiopia";
  return countryCode ?? "";
}

const footerActionClass = [
  "inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-3",
  "border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)]",
  "text-[13px] font-semibold text-[var(--text)]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
  "disabled:opacity-60",
].join(" ");

export function DiscoveryLocationSheet() {
  const open = true;
  const state = useSyncExternalStore(
    subscribeDiscoveryLocation,
    getDiscoveryLocationState,
    getDiscoveryLocationState
  );
  const titleId = useId();
  const [draft, setDraft] = useState<DiscoverySelectionDraft>(() => draftFromDiscoveryState(state));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DiscoveryCityChoice[]>([]);
  const [searching, setSearching] = useState(false);
  const [radiusOpen, setRadiusOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [appliedPulse, setAppliedPulse] = useState(false);
  const [applying, setApplying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [suggestProfileCity] = useState(() =>
    suggestShowOnProfile(getDiscoveryLocationState().identity.mode)
  );
  const [showOnProfile, setShowOnProfile] = useState(false);
  const [translateY, setTranslateY] = useState(0);
  const [dragTransition, setDragTransition] = useState(false);
  const searchEpoch = useRef(0);
  const saveNoticeEpoch = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const closingRef = useRef(false);
  const dragRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  usePublishedVideoObscuringOverlay(open, "discovery-location-sheet");

  useEffect(() => acquirePullToRefreshBlock(), []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setRadiusOpen(false);
    const epoch = ++searchEpoch.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchDiscoveryCities(trimmed)
        .then((rows) => {
          if (searchEpoch.current !== epoch) return;
          setResults(rows);
        })
        .catch(() => {
          if (searchEpoch.current !== epoch) return;
          setResults([]);
        })
        .finally(() => {
          if (searchEpoch.current === epoch) setSearching(false);
        });
    }, DISCOVERY_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!appliedPulse) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setAppliedPulse(false), reduced ? 900 : 1400);
    return () => window.clearTimeout(timer);
  }, [appliedPulse]);

  const dismiss = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    saveNoticeEpoch.current += 1;
    setLocating(false);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      closeDiscoveryLocationSheet();
      return;
    }
    setDragTransition(true);
    setTranslateY(typeof window === "undefined" ? 480 : Math.max(window.innerHeight, 480));
    closeTimerRef.current = window.setTimeout(() => {
      closeDiscoveryLocationSheet();
    }, DISMISS_EXIT_MS);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    const unsub = subscribeAndroidHardwareBack(() => dismiss());
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsub();
      if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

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
    if (!start || event.pointerId !== start.id || closingRef.current) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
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
      dismiss();
      return;
    }
    setDragTransition(true);
    setTranslateY(0);
  };

  const focusSearchFromCard = () => {
    const el = searchRef.current;
    if (!el) return;
    focusSearchWithoutScroll(el);
  };

  const onSummaryPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (isDiscoveryLocationInfoTarget(event.target)) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    focusSearchFromCard();
  };

  const onSummaryClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (isDiscoveryLocationInfoTarget(event.target)) return;
    focusSearchFromCard();
  };

  const onSummaryKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (isDiscoveryLocationInfoTarget(event.target)) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    focusSearchFromCard();
  };

  async function maybeOfferProfileCity(
    placeId: number | null,
    mode: "automatic" | "manual"
  ) {
    if (!suggestProfileCity || !showOnProfile || placeId == null) return;
    try {
      await saveProfileLocation({ show: true, mode, placeId });
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Profile city was not saved."
      );
    }
  }

  async function useCurrentLocation() {
    if (locating || applying) return;
    if (!deviceReadAllowed(getDiscoveryLocationState().permission)) {
      setNotice("Location permission is off. Search for a city instead.");
      return;
    }
    setLocating(true);
    setNotice(null);
    try {
      const result = await requestForegroundDiscovery(draft.radiusMeters);
      if (result.status === "superseded") {
        setLocating(false);
        return;
      }
      if (result.status === "failed") {
        setLocating(false);
        setNotice(currentLocationFailureMessage(result.reason));
        return;
      }
      if (result.status === "kept") {
        setLocating(false);
        setNotice("This reading is less precise than the location already saved.");
        return;
      }
      setDraft(draftFromDiscoveryState(getDiscoveryLocationState()));
      setQuery("");
      setResults([]);
      setLocating(false);
      setAppliedPulse(true);
      const noticeEpoch = ++saveNoticeEpoch.current;
      void presentDiscoveryLocationSaveNotice({
        isCurrent: () => saveNoticeEpoch.current === noticeEpoch && !closingRef.current,
        setNotice,
      });
      await maybeOfferProfileCity(result.placeId, "automatic");
    } catch {
      setLocating(false);
      setNotice("That location could not be saved on this device.");
    }
  }

  async function applyCity(city: DiscoveryCityChoice) {
    if (applying) return;
    setLocating(false);
    setApplying(true);
    setNotice(null);
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    try {
      await commitDiscoverySelection({
        mode: "manual",
        city,
        radiusMeters: draft.radiusMeters,
        deviceFix: null,
        resolved: null,
      });
      setDraft(draftFromDiscoveryState(getDiscoveryLocationState()));
      setQuery("");
      setResults([]);
      setApplying(false);
      setAppliedPulse(true);
      const noticeEpoch = ++saveNoticeEpoch.current;
      void presentDiscoveryLocationSaveNotice({
        isCurrent: () => saveNoticeEpoch.current === noticeEpoch && !closingRef.current,
        setNotice,
      });
      await maybeOfferProfileCity(city.geonameId, "manual");
    } catch {
      setApplying(false);
      setNotice("That city could not be saved on this device.");
    }
  }

  async function applyRadius(meters: number) {
    const current = getDiscoveryLocationState();
    if (current.identity.mode === "legacy" || current.identity.mode === "unset") return;
    try {
      await commitDiscoverySelection({
        mode: current.source === "manual" ? "manual" : "automatic",
        city: null,
        radiusMeters: meters,
        deviceFix: null,
        resolved: null,
      });
    } catch {
      setNotice("That distance could not be saved on this device.");
    }
  }

  const applied = discoverySourceDescription(state);
  const inherited = !draft.city && (state.source === "legacy" || state.identity.mode === "legacy");
  const cityName = draft.city
    ? draft.city.matchedName && draft.city.matchedName.toLowerCase() !== draft.city.name.toLowerCase()
      ? `${draft.city.name} (${draft.city.matchedName})`
      : draft.city.name
    : applied.title;
  const country = summaryCountry(
    draft.city?.countryCode ?? state.identity.countryCode,
    draft.city?.countryName,
    inherited
  );
  const distanceCountry = draft.city?.countryCode ?? state.identity.countryCode ?? (inherited ? "ET" : null);
  const searchingNow = query.trim().length >= 2;
  const distanceLabel = formatDiscoveryDistance(draft.radiusMeters, distanceCountry);

  return (
    <BottomDrawer
      open={open}
      onClose={dismiss}
      showCloseButton={false}
      transparentSheet
      scrollLockMode="android-overflow"
      backdropBlur={false}
      contentOwnsSafeArea
      portalClassName="z-[110]"
      maxHeight="calc(100dvh - env(safe-area-inset-top, 0px) - 12px)"
      contentClassName="flex min-h-0 flex-col p-0"
      bodyScrollable={false}
      liftWithKeyboard
    >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-discovery-location-sheet="true"
          data-discovery-location-panel="true"
          className={[
            "pointer-events-auto flex min-h-0 w-full max-w-[640px] flex-col",
            "overflow-hidden rounded-t-[28px] px-4",
            homeFiltersSheetSurfaceClass,
          ].join(" ")}
          style={{
            paddingBottom: "var(--safe-area-bottom-layout, 0px)",
            transform: translateY > 0 ? `translate3d(0, ${translateY}px, 0)` : undefined,
            transition: dragTransition
              ? `transform ${DISMISS_EXIT_MS}ms cubic-bezier(0.22, 1, 0.32, 1)`
              : undefined,
          }}
        >
          <div className="relative mb-3 flex h-8 shrink-0 items-center justify-center">
            <div
              data-discovery-location-drag-handle="true"
              className="absolute inset-0 flex cursor-grab items-end justify-center pb-1 touch-none"
              style={{ touchAction: "none" }}
              onPointerDown={onHandlePointerDown}
              onPointerMove={onHandlePointerMove}
              onPointerUp={endHandleDrag}
              onPointerCancel={endHandleDrag}
            >
              <span className="h-1 w-11 rounded-full bg-[var(--text)]/25 app-light:bg-[var(--text)]/35" aria-hidden />
            </div>
            <button
              type="button"
              className="absolute right-0 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text)]/70"
              aria-label="Close location"
              data-discovery-location-close="true"
              onClick={dismiss}
            >
              <PiX className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="flex min-h-0 flex-col">
            <section
              className={[
                "relative w-full shrink-0 rounded-2xl bg-[color-mix(in_oklab,var(--surface-2)_72%,white)] px-3 shadow-[0_10px_28px_rgba(0,0,0,0.32)]",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
                searchingNow ? "mb-2 py-2" : "mb-3 py-3",
              ].join(" ")}
              aria-labelledby={titleId}
              tabIndex={0}
              data-discovery-location-summary={draft.deviceFix ? "device" : "chosen"}
              data-discovery-location-acquiring={locating ? "true" : "false"}
              onPointerDown={onSummaryPointerDown}
              onClick={onSummaryClick}
              onKeyDown={onSummaryKeyDown}
            >
              {locating ? (
                <span
                  aria-hidden
                  data-discovery-location-loading-outline="true"
                  className="discovery-location-loading-outline pointer-events-none absolute inset-0 rounded-2xl"
                />
              ) : null}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id={titleId}
                    className={[
                      "text-[13px] font-semibold",
                      draft.deviceFix
                        ? "normal-case tracking-normal"
                        : "text-[10px] uppercase tracking-[0.14em] text-[var(--text)]/42 app-light:text-[var(--text)]/75",
                    ].join(" ")}
                    style={draft.deviceFix ? { color: DISCOVERY_RADIUS_ACCENT } : undefined}
                  >
                    {draft.deviceFix ? "Your location" : "Discovery location"}
                  </h2>
                  <button
                    type="button"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text)]/45"
                    aria-label="About this location"
                    aria-expanded={infoOpen}
                    data-discovery-location-info="true"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      setInfoOpen((value) => !value);
                    }}
                  >
                    <PiInfo className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
                {state.identity.mode === "unset" ? (
                  <p className="mt-1 text-[12px] font-normal normal-case tracking-normal leading-snug text-[var(--text)]/70">
                    Selecting a location helps you discover nearby experiences and events.
                  </p>
                ) : null}
                <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[16px] font-semibold text-[var(--text)]">
                  {draft.deviceFix ? (
                    <PiCheckCircleFill className="h-4 w-4 shrink-0" style={{ color: DISCOVERY_RADIUS_ACCENT }} aria-hidden />
                  ) : (
                    <PiMapPinFill className="h-4 w-4 shrink-0 text-[var(--brand)]" aria-hidden />
                  )}
                  <span className="min-w-0 truncate">
                    {cityName}
                    {country ? (
                      <span className="font-normal text-[var(--text)]/65">{`, ${country}`}</span>
                    ) : null}
                  </span>
                  {appliedPulse ? (
                    <PiCheckCircleFill
                      className="h-4 w-4 shrink-0 motion-safe:animate-pulse"
                      style={{ color: DISCOVERY_RADIUS_ACCENT }}
                      data-discovery-location-applied="true"
                      aria-label="Location updated"
                    />
                  ) : null}
                </p>
                {infoOpen ? (
                  <p className="mt-2 text-[12px] leading-snug text-[var(--text)]/75">
                    {cityName}
                    {country ? `, ${country}` : ""}. This is where you browse. It is not shown on your profile.
                    {" "}
                    {draft.deviceFix ? "From this device." : draft.city ? "You chose this city." : applied.detail}
                  </p>
                ) : null}
              </div>
            </section>
            {suggestProfileCity ? (
              <label className="mb-3 flex w-full shrink-0 items-start gap-2 text-[12px] leading-snug text-[var(--text)]/75">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={showOnProfile}
                  onChange={(event) => setShowOnProfile(event.target.checked)}
                />
                <span>
                  Show city and country on your profile. This stays off until you turn it on. Where you browse stays private.
                </span>
              </label>
            ) : null}
            <div className="relative w-full shrink-0">
              <PiMagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text)]/45" aria-hidden />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onPointerDown={(event) => {
                  if (document.activeElement === event.currentTarget) return;
                  event.preventDefault();
                  focusSearchWithoutScroll(event.currentTarget);
                }}
                placeholder="Search cities"
                aria-label="Search cities"
                enterKeyHint="search"
                className="h-10 w-full rounded-full border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)] pl-9 pr-3 text-[16px] text-[var(--text)] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
              />
            </div>
            {searchingNow ? (
              <ul
                className="mt-2 max-h-40 min-h-0 w-full shrink overflow-y-auto overscroll-contain"
                aria-label="City results"
                data-discovery-location-results="true"
              >
                {searching ? <li className="px-2 py-2 text-center text-[13px] text-[var(--text)]/60">Searching</li> : null}
                {results.map((city) => {
                  const selected = draft.city?.geonameId === city.geonameId && !draft.deviceFix;
                  const region = [city.admin1Name, city.countryName ?? city.countryCode].filter(Boolean).join(", ");
                  const name =
                    city.matchedName && city.matchedName.toLowerCase() !== city.name.toLowerCase()
                      ? `${city.name} (${city.matchedName})`
                      : city.name;
                  return (
                    <li key={city.geonameId}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        className={[
                          "flex w-full flex-col rounded-2xl px-3 py-2 text-left",
                          selected ? "bg-[var(--brand)] text-[var(--brand-ink)]" : "text-[var(--text)]",
                        ].join(" ")}
                        onClick={() => void applyCity(city)}
                      >
                        <span className="text-[14px] font-semibold">{name}</span>
                        <span className="text-[12px] opacity-75">{region}</span>
                      </button>
                    </li>
                  );
                })}
                {!searching && results.length === 0 ? (
                  <li className="px-2 py-2 text-center text-[13px] text-[var(--text)]/60">No matching city</li>
                ) : null}
              </ul>
            ) : null}
            <div className="mt-3 flex w-full shrink-0 gap-2">
              <button
                type="button"
                className={[
                  "inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-3",
                  "border-0 bg-white text-black app-light:bg-black app-light:text-white",
                  "text-[13px] font-semibold",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
                  "disabled:opacity-60",
                  locating ? "motion-safe:animate-pulse" : "",
                ].join(" ")}
                data-discovery-current-location="true"
                data-discovery-current-location-pending={locating ? "true" : "false"}
                aria-busy={locating}
                disabled={locating || applying}
                onClick={() => void useCurrentLocation()}
              >
                <PiCrosshair className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">{locating ? "Finding location" : "Current location"}</span>
              </button>
              <button
                type="button"
                className={footerActionClass}
                aria-expanded={radiusOpen}
                aria-label={`Distance, ${distanceLabel}`}
                onClick={() => {
                  setQuery("");
                  setResults([]);
                  setRadiusOpen((value) => !value);
                }}
              >
                <PiRuler className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate text-[15px] font-semibold" style={{ color: DISCOVERY_RADIUS_ACCENT }}>
                  {distanceLabel}
                </span>
                <PiCaretDown className={["h-3.5 w-3.5 shrink-0", radiusOpen ? "rotate-180" : ""].join(" ")} aria-hidden />
              </button>
            </div>
            {radiusOpen && !searchingNow ? (
              <div className="mt-3 w-full shrink-0">
                <DiscoveryRadiusArc
                  meters={draft.radiusMeters}
                  countryCode={distanceCountry}
                  onChange={(meters) => setDraft((current) => ({ ...current, radiusMeters: meters }))}
                  onSettle={(meters) => {
                    setDraft((current) => ({ ...current, radiusMeters: meters }));
                    void applyRadius(meters);
                  }}
                />
              </div>
            ) : null}
            {notice ? (
              <p className="mt-3 w-full pb-2 text-center text-[13px] text-[var(--text)]" role="status">
                {notice}
              </p>
            ) : (
              <div className="h-3" aria-hidden />
            )}
          </div>
        </div>
    </BottomDrawer>
  );
}
