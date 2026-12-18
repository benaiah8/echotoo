import { useEffect, useRef, useState } from "react";
import { PiArrowClockwise, PiCheck, PiInfo, PiMagnifyingGlass, PiMapPin } from "react-icons/pi";
import { editProfileFieldFillClass } from "../../lib/glassActionSheetStyles";
import {
  canonicalDiscoveryCityTitle,
  cityChoiceLabel,
  currentLocationFailureMessage,
  previewCurrentLocation,
  searchDiscoveryCities,
  type DiscoveryCityChoice,
} from "../../lib/discoveryLocationSelector";
import { discoveryAccountId, getConfirmedDeviceLocation, getDiscoveryLocationState } from "../../lib/discoveryLocation";
import {
  decideProfileDeviceRefresh,
  deviceReadAllowed,
  forgetOwnProfileLocationDraft,
  profilePlaceForMode,
  profileCountryName,
  PROFILE_DEVICE_REFRESH_DEADLINE_MS,
  rememberResolvedProfileLocation,
  publishProfileCityRefresh,
  readProfileLocation,
  recallOwnProfileLocationDraft,
  saveProfileLocation,
  settleProfileRefreshWithin,
  type ProfileLocationMode,
  type ProfileLocationPreference,
} from "../../lib/profileLocation";

type ProfilePublicCityFieldProps = {
  profileId: string;
};

type CityLabel = {
  city: string | null;
  countryCode: string | null;
};

function LocationChoiceButton({
  active,
  label,
  ariaLabel,
  disabled,
  onClick,
}: {
  active: boolean;
  label: string;
  ariaLabel: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={[
        "flex h-10 w-full min-w-0 items-center justify-center gap-1.5 rounded-full px-2 text-[12px] font-medium disabled:opacity-60",
        active
          ? "bg-[color-mix(in_oklab,#8d6a45_28%,transparent)] text-[#e7d3c0] app-light:bg-[color-mix(in_oklab,#8d6a45_16%,white)] app-light:text-[#5c4030]"
          : "bg-[color-mix(in_oklab,var(--text)_8%,transparent)] text-[var(--text)]/50",
      ].join(" ")}
    >
      <span
        className={[
          "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border",
          active ? "border-[#8d6a45] bg-[#8d6a45] text-white" : "border-current",
        ].join(" ")}
        aria-hidden
      >
        {active ? <PiCheck className="h-2.5 w-2.5" /> : null}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function applyPreference(
  preference: ProfileLocationPreference,
  setters: {
    setCity: (value: string | null) => void;
    setCountryCode: (value: string | null) => void;
    setPlaceId: (value: number | null) => void;
    setMode: (value: ProfileLocationMode) => void;
    setShowOnProfile: (value: boolean) => void;
  }
) {
  setters.setCity(preference.city);
  setters.setCountryCode(preference.countryCode);
  setters.setPlaceId(preference.placeId);
  setters.setMode(preference.mode);
  setters.setShowOnProfile(preference.showOnProfile);
}

export function ProfilePublicCityField({ profileId }: ProfilePublicCityFieldProps) {
  const [city, setCity] = useState<string | null>(
    () => recallOwnProfileLocationDraft(profileId)?.city ?? null
  );
  const [countryCode, setCountryCode] = useState<string | null>(
    () => recallOwnProfileLocationDraft(profileId)?.countryCode ?? null
  );
  const [placeId, setPlaceId] = useState<number | null>(
    () => recallOwnProfileLocationDraft(profileId)?.placeId ?? null
  );
  const [mode, setMode] = useState<ProfileLocationMode>(
    () => recallOwnProfileLocationDraft(profileId)?.mode ?? "automatic"
  );
  const [showOnProfile, setShowOnProfile] = useState(
    () => recallOwnProfileLocationDraft(profileId)?.showOnProfile ?? false
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DiscoveryCityChoice[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const editedRef = useRef(false);
  const requestRef = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    const setters = { setCity, setCountryCode, setPlaceId, setMode, setShowOnProfile };
    void readProfileLocation().then((server) => {
      if (cancelled || editedRef.current) return;
      const serverChosen = server != null && server.placeId != null && server.placeId > 0;
      if (serverChosen && server) {
        applyPreference(server, setters);
        forgetOwnProfileLocationDraft();
        setMessage(null);
        return;
      }
      const draft = recallOwnProfileLocationDraft(profileId);
      if (draft && (draft.placeId != null || draft.city)) {
        applyPreference(draft, setters);
        return;
      }
      if (server) {
        applyPreference(server, setters);
        setMessage(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [profileId]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchDiscoveryCities(trimmed).then((cities) => {
        if (!cancelled) setResults(cities.slice(0, 6));
      }).catch(() => {
        if (!cancelled) setResults([]);
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  async function persist(
    next: { show: boolean; mode: ProfileLocationMode; placeId: number | null },
    label: CityLabel
  ) {
    if (next.show === showOnProfile && next.mode === mode && next.placeId === placeId) {
      setLocating(false);
      return;
    }
    setBusy(true);
    setMessage(null);
    const previous = { show: showOnProfile, mode, placeId, city, countryCode };
    editedRef.current = true;
    setShowOnProfile(next.show);
    setMode(next.mode);
    setPlaceId(next.placeId);
    setCity(label.city);
    setCountryCode(label.countryCode);
    try {
      const saved = await saveProfileLocation(next);
      setShowOnProfile(saved.showOnProfile);
      setMode(saved.mode);
      setPlaceId(saved.placeId ?? next.placeId);
      setCity(next.show ? saved.city ?? label.city : label.city);
      setCountryCode(next.show ? saved.countryCode ?? label.countryCode : label.countryCode);
      setQuery("");
      setResults([]);
      forgetOwnProfileLocationDraft();
      const kept = {
        showOnProfile: saved.showOnProfile,
        mode: saved.mode,
        placeId: saved.placeId ?? next.placeId,
        city: next.show ? saved.city ?? label.city : label.city,
        countryCode: next.show ? saved.countryCode ?? label.countryCode : label.countryCode,
      };
      rememberResolvedProfileLocation(kept);
      publishProfileCityRefresh({
        profileId,
        profile_place_id: next.show ? kept.placeId : null,
        profile_city: next.show ? kept.city : null,
        profile_country_code: next.show ? kept.countryCode : null,
      });
    } catch (error) {
      setShowOnProfile(previous.show);
      setMode(previous.mode);
      setPlaceId(previous.placeId);
      setCity(previous.city);
      setCountryCode(previous.countryCode);
      setMessage(error instanceof Error ? error.message : "Couldn't save that city.");
    } finally {
      setBusy(false);
      setLocating(false);
    }
  }

  async function updateFromDevice() {
    if (busy || locating) return;
    if (!deviceReadAllowed(getDiscoveryLocationState().permission)) {
      setMessage("Location permission is off. Search for a city instead.");
      return;
    }
    const request = ++requestRef.current;
    const accountAtStart = discoveryAccountId();
    setLocating(true);
    setMessage(null);
    try {
      const preview = await settleProfileRefreshWithin(
        previewCurrentLocation(),
        { ok: false as const, reason: "timeout" as const },
        PROFILE_DEVICE_REFRESH_DEADLINE_MS
      );
      if (request !== requestRef.current) return;
      const decision = decideProfileDeviceRefresh({
        accountAtStart,
        accountNow: discoveryAccountId(),
        browsingPlaceId: getDiscoveryLocationState().identity.placeId,
        preview: preview.ok
          ? {
              ok: true,
              placeId: preview.resolved.placeId,
              city: canonicalDiscoveryCityTitle(
                preview.resolved.label ?? preview.city.name,
                preview.city.name
              ),
              countryCode: preview.resolved.countryCode ?? preview.city.countryCode,
            }
          : { ok: false, reason: preview.reason },
      });
      if (decision.action === "ignore") return;
      if (decision.action === "keep") {
        setMessage(
          decision.reason === "unmatched"
            ? "This reading didn't match a city. Search for one instead."
            : currentLocationFailureMessage(decision.reason)
        );
        return;
      }
      await persist(
        { show: showOnProfile, mode: "automatic", placeId: decision.placeId },
        { city: decision.city, countryCode: decision.countryCode }
      );
    } finally {
      if (request === requestRef.current) setLocating(false);
    }
  }

  function chooseManual(result: DiscoveryCityChoice) {
    const nextPlaceId = profilePlaceForMode({
      mode: "manual",
      confirmedPlaceId: getConfirmedDeviceLocation()?.identity.placeId ?? null,
      manualPlaceId: result.geonameId,
      browsingPlaceId: getDiscoveryLocationState().identity.placeId,
    });
    setQuery("");
    setResults([]);
    searchRef.current?.blur();
    void persist(
      { show: showOnProfile, mode: "manual", placeId: nextPlaceId },
      {
        city: canonicalDiscoveryCityTitle(result.name, result.name),
        countryCode: result.countryCode || result.countryName,
      }
    );
  }

  function enableAutomatic() {
    editedRef.current = true;
    void updateFromDevice();
  }

  function disableAutomatic() {
    editedRef.current = true;
    void persist({ show: showOnProfile, mode: "manual", placeId }, { city, countryCode });
  }

  const shown = [city, profileCountryName(countryCode)].filter(Boolean).join(", ");
  const automatic = mode === "automatic";

  return (
    <section
      data-profile-location="true"
      className={`rounded-2xl p-3.5 ${editProfileFieldFillClass}`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-[var(--text)]">Location</h3>
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--text)]/55"
          aria-label="About profile location"
          aria-expanded={infoOpen}
          onClick={() => setInfoOpen((open) => !open)}
        >
          <PiInfo className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      {infoOpen ? (
        <p className="mb-3 text-[12px] leading-snug text-[var(--text)]/65">
          Only your city and country can appear on your profile. Where you browse stays private.
        </p>
      ) : null}
      {shown ? (
        <div className="flex min-h-11 w-full items-center gap-2 rounded-full bg-white px-3 py-2 app-light:bg-neutral-950">
          <PiMapPin className="h-4 w-4 shrink-0 text-[#7c6bf2]" aria-hidden />
          <span
            data-profile-city-label
            className="min-w-0 flex-1 text-left text-[14px] font-semibold leading-snug text-[#7c6bf2]"
          >
            {locating ? "Finding your city…" : shown}
          </span>
          <button
            type="button"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-white disabled:opacity-60 app-light:bg-white app-light:text-neutral-950"
            aria-label="Update current location"
            disabled={busy || locating}
            onClick={() => void updateFromDevice()}
          >
            <PiArrowClockwise className={`h-3.5 w-3.5 ${locating ? "animate-spin" : ""}`} aria-hidden />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="flex h-11 w-full items-center gap-2 rounded-full bg-white px-3 text-left text-[14px] font-semibold text-neutral-950 disabled:opacity-60 app-light:bg-neutral-950 app-light:text-white"
          disabled={busy || locating}
          onClick={() => void updateFromDevice()}
        >
          <PiMapPin className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            {locating ? "Finding your city…" : "Set current location"}
          </span>
        </button>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <LocationChoiceButton
          active={automatic}
          label="Automatic"
          ariaLabel="Automatic location"
          disabled={busy || locating}
          onClick={() => {
            if (automatic) disableAutomatic();
            else enableAutomatic();
          }}
        />
        <LocationChoiceButton
          active={showOnProfile}
          label="On profile"
          ariaLabel="Show on profile"
          disabled={busy || locating}
          onClick={() => {
            const next = !showOnProfile;
            if (next && placeId == null) {
              setMessage("Choose a city before showing it on your profile.");
              return;
            }
            void persist({ show: next, mode, placeId }, { city, countryCode });
          }}
        />
      </div>
      <div className="relative mt-3">
        <input
          className="h-10 w-full rounded-full border border-[color-mix(in_oklab,var(--text)_18%,transparent)] bg-transparent pl-3 pr-10 text-sm text-[var(--text)]"
          ref={searchRef}
          value={query}
          placeholder="Search custom city"
          aria-label="Search custom city"
          onChange={(event) => setQuery(event.target.value)}
        />
        <PiMagnifyingGlass className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text)]/45" aria-hidden />
        {query.trim().length >= 2 && results.length > 0 ? (
          <ul className="mt-2 overflow-hidden rounded-xl border border-[color-mix(in_oklab,var(--text)_12%,transparent)]">
            {results.map((result) => (
              <li key={result.geonameId}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-sm text-[var(--text)]"
                  disabled={busy}
                  onClick={() => chooseManual(result)}
                >
                  {cityChoiceLabel(result)}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {message ? <p className="mt-2 text-[12px] text-[var(--text)]/65">{message}</p> : null}
    </section>
  );
}
