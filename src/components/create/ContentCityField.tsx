/**
 * Post location inside Create Settings. Search replaces the settings body.
 * It does not open a second popup, change browsing location, or ask for a radius.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { PiMapPin, PiPencilSimple } from "react-icons/pi";
import {
  chooseComposerCity,
  contentCanvasCityVisible,
  contentLocationUiVisible,
  contentPlaceFromCity,
  getComposerPlaceView,
  devicePlaceSuggestion,
  subscribeComposerPlace,
  type ContentPlaceSelection,
} from "../../lib/contentLocation";
import { getDiscoveryLocationState, subscribeDiscoveryLocation } from "../../lib/discoveryLocation";
import {
  DISCOVERY_SEARCH_DEBOUNCE_MS,
  cityChoiceLabel,
  searchDiscoveryCities,
  type DiscoveryCityChoice,
} from "../../lib/discoveryLocationSelector";

function focusCitySearchWithoutScroll(el: HTMLInputElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

function onCitySearchPointerDown(event: ReactPointerEvent<HTMLInputElement>): void {
  if (document.activeElement === event.currentTarget) return;
  event.preventDefault();
  focusCitySearchWithoutScroll(event.currentTarget);
}

type Props = {
  kind: "post" | "event";
  editing?: boolean;
  onEdit: () => void;
};

export default function ContentCityField({ kind, editing = false, onEdit }: Props) {
  const view = useSyncExternalStore(
    subscribeComposerPlace,
    getComposerPlaceView,
    getComposerPlaceView
  );
  if (!contentLocationUiVisible()) return null;

  const city = view.place?.name ?? null;
  const summary = city || "Choose a city";

  return (
    <section data-content-city="true">
      <p className="text-[12px] font-semibold leading-snug text-[var(--text)]">Post location</p>
      <button
        type="button"
        className="mt-2 flex h-10 w-full items-center gap-2 rounded-full bg-white px-3 text-left text-black app-light:bg-black app-light:text-white"
        aria-label={`${kind === "event" ? "Event" : "Post"} location${editing ? ", saved with this post" : ""}, ${summary}`}
        onClick={onEdit}
      >
        <PiMapPin className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{summary}</span>
        <PiPencilSimple className="h-4 w-4 shrink-0 opacity-70" aria-hidden />
      </button>
    </section>
  );
}

export function ContentCityPicker({
  kind,
  editing = false,
  onPick,
}: {
  kind: "post" | "event";
  editing?: boolean;
  onPick: (place: ContentPlaceSelection) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DiscoveryCityChoice[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const epoch = useRef(0);
  const assigned = useSyncExternalStore(
    subscribeComposerPlace,
    getComposerPlaceView,
    getComposerPlaceView
  );

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      setSearchFailed(false);
      return;
    }
    const token = ++epoch.current;
    setSearching(true);
    setSearchFailed(false);
    const timer = window.setTimeout(() => {
      void searchDiscoveryCities(trimmed).then(
        (rows) => {
          if (token !== epoch.current) return;
          setResults(rows);
          setSearching(false);
        },
        () => {
          if (token !== epoch.current) return;
          setResults([]);
          setSearching(false);
          setSearchFailed(true);
        }
      );
    }, DISCOVERY_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const choose = (place: ContentPlaceSelection) => {
    chooseComposerCity(place, kind, editing);
    onPick(place);
  };
  const assignedCity = assigned.place?.name?.trim() || null;
  const assignedCountry =
    assigned.place?.countryName?.trim() ||
    (assigned.place?.countryCode === "US"
      ? "United States"
      : assigned.place?.countryCode === "ET"
        ? "Ethiopia"
        : assigned.place?.countryCode ?? null);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden" data-content-city-picker="true">
      {assignedCity ? (
        <div
          data-content-city-current="true"
          className="flex min-w-0 shrink-0 items-center gap-1.5 rounded-2xl bg-[color-mix(in_oklab,var(--surface-2)_72%,white)] px-3 py-2 shadow-[0_10px_28px_rgba(0,0,0,0.32)]"
        >
          <PiMapPin className="h-4 w-4 shrink-0 text-[var(--brand)]" aria-hidden />
          <p className="min-w-0 truncate text-[14px] font-semibold text-[var(--text)]">
            {assignedCity}
            {assignedCountry ? (
              <span className="font-normal text-[var(--text)]/65">{`, ${assignedCountry}`}</span>
            ) : null}
          </p>
        </div>
      ) : null}
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onPointerDown={onCitySearchPointerDown}
        placeholder="Search cities"
        aria-label="Search cities"
        enterKeyHint="search"
        className="h-10 shrink-0 rounded-full border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)] px-3 text-[16px] text-[var(--text)] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand)]"
      />
      <ul className="max-h-64 min-h-0 overflow-y-auto overscroll-contain" aria-label="City results" data-content-city-results="true">
        {searching ? <li className="px-1 py-2 text-[13px] text-[var(--text)]/55">Searching</li> : null}
        {searchFailed ? (
          <li className="px-1 py-2 text-[13px] text-[var(--text)]/70">City search failed. Try again.</li>
        ) : null}
        {!searching && !searchFailed && query.trim().length >= 2 && results.length === 0 ? (
          <li className="px-1 py-2 text-[13px] text-[var(--text)]/55">No cities found.</li>
        ) : null}
        {results.map((city) => (
          <li key={city.geonameId}>
            <button
              type="button"
              className="flex w-full rounded-xl px-2 py-2 text-left text-[13px] text-[var(--text)] hover:bg-[var(--glass-active-bg)]"
              onClick={() => choose(contentPlaceFromCity(city))}
            >
              {cityChoiceLabel(city)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function readDevicePlaceId(): number | null {
  return devicePlaceSuggestion(getDiscoveryLocationState())?.geonameId ?? null;
}

/** Confirmed content city, left-aligned with the composer toolbar. Local posts stay clear. */
export function ContentCityCanvasCue({
  kind,
  onEdit,
}: {
  kind: "post" | "event";
  onEdit: () => void;
}) {
  const view = useSyncExternalStore(
    subscribeComposerPlace,
    getComposerPlaceView,
    getComposerPlaceView
  );
  const devicePlaceId = useSyncExternalStore(
    subscribeDiscoveryLocation,
    readDevicePlaceId,
    () => null
  );
  if (!contentLocationUiVisible()) return null;
  const placeId = view.place?.geonameId ?? null;
  if (
    !contentCanvasCityVisible({
      kind,
      source: view.source,
      placeId,
      devicePlaceId,
    }) ||
    !view.place
  ) {
    return null;
  }
  const city = view.place.name;
  return (
    <div className="pointer-events-auto relative z-[38] mb-2.5 flex w-full justify-start" data-content-city-canvas>
      <button
        type="button"
        data-content-city-canvas-pill
        className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[color-mix(in_oklab,#7c6bf2_22%,transparent)] px-2.5 py-1 text-[12px] font-medium leading-snug text-[#ddd6ff] app-light:bg-[color-mix(in_oklab,#7c6bf2_14%,white)] app-light:text-[#3f2f9a]"
        aria-label={`Post location, ${city}`}
        onClick={onEdit}
      >
        <PiMapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">{city}</span>
        <PiPencilSimple className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
      </button>
    </div>
  );
}
