/**
 * Shared discovery-location actions. Screens use the same module.
 * A missing production RPC leaves the local identity in place.
 */
import { supabase } from "./supabaseClient";
import {
  DISCOVERY_DEFAULT_RADIUS_METERS,
  DISCOVERY_MAX_RADIUS_METERS,
  DISCOVERY_MIN_RADIUS_METERS,
} from "./discoveryIdentity";
import {
  GEOGRAPHIC_DISCOVERY_RPC_ENABLED,
  internationalDiscoveryClosed,
} from "./discoveryRequest";
import { GEOGRAPHIC_PRIVATE_CLIENT_ENABLED } from "./featureFlags";
import { discoveryChoiceEpoch } from "./discoveryBootstrap";
import { persistCurrentDiscoveryPreference } from "./discoveryPreferenceSync";
import { deviceReadAllowed } from "./profileLocation";
import { cancelNativeIosLocation } from "./nativeIosLocation";
import {
  CITY_LEVEL_ACCURACY_METERS,
  applyDeviceFix,
  applyExplicitDeviceSelection,
  attemptIsDue,
  discoveryAccountId,
  explicitDeviceSelectionDecision,
  getDiscoveryLocationState,
  readDeviceFixReport,
  setDiscoveryRadius,
  useLegacyDiscovery,
  useManualDiscovery,
  type CountryConfidence,
  type DeviceFix,
  type DeviceLocationStage,
  type DiscoveryLocationState,
  type ResolvedDeviceLocation,
} from "./discoveryLocation";

export const DISCOVERY_SEARCH_DEBOUNCE_MS = 300;
export const DISCOVERY_SEARCH_LIMIT = 20;

/** Shown only in the private development opt-in. Production and store builds hide it. */
export const DISCOVERY_LOCATION_UI_ENABLED = GEOGRAPHIC_PRIVATE_CLIENT_ENABLED;

export type DiscoveryCityChoice = {
  geonameId: number;
  name: string;
  admin1Name: string | null;
  countryCode: string;
  countryName: string | null;
  timeZone: string;
  latitude: number;
  longitude: number;
  matchedName: string | null;
};

export const DISCOVERY_RADIUS_PRESETS_METERS = [5_000, 10_000, 25_000, 50_000, 75_000, 100_000];

export type DiscoverySelectionDraft = {
  mode: "legacy" | "automatic" | "manual";
  city: DiscoveryCityChoice | null;
  radiusMeters: number;
  deviceFix: DeviceFix | null;
  resolved: ResolvedDeviceLocation | null;
};

export function draftFromDiscoveryState(state: DiscoveryLocationState): DiscoverySelectionDraft {
  return {
    mode:
      state.source === "manual"
        ? "manual"
        : state.source === "automatic"
          ? "automatic"
          : "legacy",
    city: null,
    radiusMeters: state.identity.radiusMeters ?? DISCOVERY_DEFAULT_RADIUS_METERS,
    deviceFix: null,
    resolved: null,
  };
}

/** Canonical place name. A search alias stays in the result row, not the summary. */
export function canonicalDiscoveryCityTitle(label: string | null | undefined, fallback: string): string {
  const first = label?.split(",")[0]?.trim() || fallback;
  const canonical = first.replace(/\s+\([^)]+\)\s*$/, "").trim();
  return canonical || fallback;
}

export function discoverySourceDescription(state: DiscoveryLocationState): {
  title: string;
  detail: string;
} {
  if (state.basis === "unresolved" || state.identity.mode === "unset") {
    return {
      title: "No city yet",
      detail: "Choose a city or use current location.",
    };
  }
  if (state.source === "automatic" && state.basis === "chosen" && state.lastFix) {
    return {
      title: canonicalDiscoveryCityTitle(state.label, "Current location"),
      detail: "From this device.",
    };
  }
  if (state.source === "automatic" && state.basis === "chosen") {
    return {
      title: canonicalDiscoveryCityTitle(state.label, "Saved location"),
      detail: "Saved for this account. This device has not confirmed it.",
    };
  }
  if (state.source === "manual" && state.basis === "chosen") {
    return {
      title: canonicalDiscoveryCityTitle(state.label, "Chosen city"),
      detail: "You chose this city.",
    };
  }
  return {
    title: "Addis Ababa",
    detail: "EchoToo starts discovery here. This is not this device’s location.",
  };
}

/** True when applying again would only repeat the identity already in use. */
export function discoveryDraftIsIdle(
  draft: DiscoverySelectionDraft,
  state: DiscoveryLocationState
): boolean {
  if (draft.city || draft.deviceFix) return false;
  if (draft.mode === "legacy" || state.source === "legacy") return draft.mode === state.source;
  return (
    clampDiscoveryRadius(draft.radiusMeters) ===
    clampDiscoveryRadius(state.identity.radiusMeters ?? DISCOVERY_DEFAULT_RADIUS_METERS)
  );
}

function missingRpc(message: string | undefined): boolean {
  const text = (message ?? "").toLowerCase();
  return text.includes("could not find the function") || text.includes("schema cache");
}

export function discoveryLocationUiVisible(): boolean {
  return DISCOVERY_LOCATION_UI_ENABLED;
}

const METER_PER_MILE = 1609.344;

/** Miles are for a United States discovery city. Other countries stay in kilometers. */
export function discoveryUsesMiles(countryCode: string | null | undefined): boolean {
  return countryCode?.trim().toUpperCase() === "US";
}

export function formatDiscoveryDistance(
  radiusMeters: number,
  countryCode: string | null | undefined
): string {
  const meters = clampDiscoveryRadius(radiusMeters);
  if (discoveryUsesMiles(countryCode)) {
    const miles = Math.round((meters / METER_PER_MILE) * 10) / 10;
    const text = Number.isInteger(miles) ? miles.toFixed(0) : miles.toFixed(1);
    return `${text} mi`;
  }
  const kilometers = Math.round((meters / 1000) * 10) / 10;
  const text = Number.isInteger(kilometers) ? kilometers.toFixed(0) : kilometers.toFixed(1);
  return `${text} km`;
}

export function formatDiscoveryRadius(radiusMeters: number): string {
  return formatDiscoveryDistance(radiusMeters, null);
}

export function clampDiscoveryRadius(radiusMeters: number): number {
  const snapped = Math.round(radiusMeters / 1000) * 1000;
  return Math.min(
    DISCOVERY_MAX_RADIUS_METERS,
    Math.max(DISCOVERY_MIN_RADIUS_METERS, snapped)
  );
}

type AliasCity = { query: string; name: string; admin1: string };

const UNITED_STATES_CITIES: AliasCity[] = [
  { query: "New York", name: "New York City", admin1: "New York" },
  { query: "Los Angeles", name: "Los Angeles", admin1: "California" },
  { query: "Chicago", name: "Chicago", admin1: "Illinois" },
  { query: "Houston", name: "Houston", admin1: "Texas" },
  { query: "Phoenix", name: "Phoenix", admin1: "Arizona" },
  { query: "Las Vegas", name: "Las Vegas", admin1: "Nevada" },
];

const COUNTRY_CITY_ALIASES: Record<string, { code: string; cities: AliasCity[] }> = {
  us: { code: "US", cities: UNITED_STATES_CITIES },
  usa: { code: "US", cities: UNITED_STATES_CITIES },
  "united states": { code: "US", cities: UNITED_STATES_CITIES },
  "united states of america": { code: "US", cities: UNITED_STATES_CITIES },
  mexico: {
    code: "MX",
    cities: [
      { query: "Mexico City", name: "Mexico City", admin1: "Mexico City" },
      { query: "Guadalajara", name: "Guadalajara", admin1: "Jalisco" },
      { query: "Monterrey", name: "Monterrey", admin1: "Nuevo León" },
      { query: "Tijuana", name: "Tijuana", admin1: "Baja California" },
    ],
  },
  ethiopia: {
    code: "ET",
    cities: [
      { query: "Addis Ababa", name: "Addis Ababa", admin1: "Addis Ababa" },
      { query: "Dire Dawa", name: "Dire Dawa", admin1: "Dire Dawa" },
      { query: "Mekele", name: "Mek'ele", admin1: "Tigray" },
      { query: "Hawassa", name: "Awasa", admin1: "Sidama Region" },
    ],
  },
};

function samePlace(left: string | null | undefined, right: string): boolean {
  return (left ?? "").toLocaleLowerCase().replace(/'/g, "") === right.toLocaleLowerCase().replace(/'/g, "");
}

/** Known country names. The deployed city RPC matches place-name prefixes, not countries. */
export function countryAliasCities(query: string): { code: string; cities: string[] } | null {
  const key = query.trim().toLowerCase().replace(/\./g, "");
  const alias = COUNTRY_CITY_ALIASES[key];
  return alias ? { code: alias.code, cities: alias.cities.map((city) => city.query) } : null;
}

function pickAliasCity(
  batch: DiscoveryCityChoice[],
  city: AliasCity,
  countryCode: string
): DiscoveryCityChoice | undefined {
  return batch.find(
    (row) =>
      row.countryCode.toUpperCase() === countryCode &&
      samePlace(row.admin1Name, city.admin1) &&
      (samePlace(row.name, city.name) || samePlace(row.matchedName, city.query))
  );
}

async function searchDiscoveryCitiesRaw(
  query: string,
  offset = 0
): Promise<DiscoveryCityChoice[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const { data, error } = await supabase.rpc("search_discovery_cities", {
    p_query: trimmed,
    p_limit: DISCOVERY_SEARCH_LIMIT,
    p_offset: offset,
  });
  if (error) {
    if (missingRpc(error.message)) return [];
    throw error;
  }
  const rows = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    geonameId: Number(row.geoname_id),
    name: String(row.name ?? ""),
    admin1Name: row.admin1_name == null ? null : String(row.admin1_name),
    countryCode: String(row.country_code ?? ""),
    countryName: row.country_name == null ? null : String(row.country_name),
    timeZone: String(row.timezone ?? ""),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    matchedName: row.matched_name == null ? null : String(row.matched_name),
  }));
  return rankDiscoveryCities(trimmed, rows);
}

function wordStartsWith(value: string, needle: string): boolean {
  return value.split(/[\s,]+/).some((word) => word.startsWith(needle));
}

/**
 * Exact, then a name or word prefix, then a looser text hit.
 * Equal scores keep the incoming order. Population order is the pending
 * search_discovery_cities correction, not a local city list.
 */
export function rankDiscoveryCities(query: string, rows: DiscoveryCityChoice[]): DiscoveryCityChoice[] {
  const needle = query.trim().toLocaleLowerCase();
  const score = (city: DiscoveryCityChoice) => {
    const name = city.name.toLocaleLowerCase();
    const matched = city.matchedName?.toLocaleLowerCase() ?? "";
    if (name === needle || matched === needle) return 0;
    if (
      name.startsWith(needle) ||
      matched.startsWith(needle) ||
      wordStartsWith(name, needle) ||
      wordStartsWith(matched, needle)
    ) {
      return 1;
    }
    return 2;
  };
  return rows
    .map((city, index) => ({ city, index, score: score(city) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.city);
}

export async function searchDiscoveryCities(
  query: string,
  offset = 0
): Promise<DiscoveryCityChoice[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const key = trimmed.toLowerCase().replace(/\./g, "");
  const alias = offset === 0 ? COUNTRY_CITY_ALIASES[key] : undefined;
  if (!alias) return searchDiscoveryCitiesRaw(trimmed, offset);
  const batches = await Promise.all(alias.cities.map((city) => searchDiscoveryCitiesRaw(city.query)));
  const seen = new Set<number>();
  const rows: DiscoveryCityChoice[] = [];
  for (let index = 0; index < alias.cities.length; index += 1) {
    const hit = pickAliasCity(batches[index] ?? [], alias.cities[index], alias.code);
    if (!hit || seen.has(hit.geonameId)) continue;
    seen.add(hit.geonameId);
    rows.push(hit);
  }
  return rows;
}

export function cityChoiceLabel(city: DiscoveryCityChoice): string {
  const place =
    city.matchedName && city.matchedName.toLowerCase() !== city.name.toLowerCase()
      ? `${city.name} (${city.matchedName})`
      : city.name;
  const region = [city.admin1Name, city.countryName ?? city.countryCode]
    .filter((part) => part && part.trim() !== "")
    .join(", ");
  return region ? `${place}, ${region}` : place;
}

const RESOLVE_LOCATION_TIMEOUT_MS = 10_000;
const PREFERENCE_WRITE_TIMEOUT_MS = 15_000;

function withDeadline<T>(promise: PromiseLike<T>, ms: number, onTimeout: () => T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(onTimeout()), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(onTimeout());
      },
    );
  });
}

async function resolveDeviceCountry(fix: DeviceFix): Promise<{
  countryCode: string | null;
  confidence: CountryConfidence;
  timeZone: string | null;
  placeId: number | null;
  label: string | null;
}> {
  const timedOut: { data: unknown; error: { message: string } | null } = {
    data: null,
    error: { message: "timeout" },
  };
  const { data, error } = await withDeadline(
    supabase.rpc("resolve_discovery_location", {
      p_longitude: fix.longitude,
      p_latitude: fix.latitude,
    }),
    RESOLVE_LOCATION_TIMEOUT_MS,
    () => timedOut,
  );
  if (error || !Array.isArray(data) || data.length === 0) {
    return {
      countryCode: null,
      confidence: "none",
      timeZone: null,
      placeId: null,
      label: null,
    };
  }
  const row = data[0] as Record<string, unknown>;
  const confidence = row.country_confidence;
  return {
    countryCode: row.country_code == null ? null : String(row.country_code),
    confidence: confidence === "polygon" || confidence === "coast" ? confidence : "none",
    timeZone: row.timezone == null ? null : String(row.timezone),
    placeId: row.geoname_id == null ? null : Number(row.geoname_id),
    label: row.name == null ? null : String(row.name),
  };
}

export async function selectDiscoveryCity(
  city: DiscoveryCityChoice,
  radiusMeters = DISCOVERY_DEFAULT_RADIUS_METERS
): Promise<DiscoveryLocationState> {
  const next = useManualDiscovery({
    countryCode: city.countryCode,
    latitude: city.latitude,
    longitude: city.longitude,
    placeId: city.geonameId,
    timeZone: city.timeZone,
    label: cityChoiceLabel(city),
    radiusMeters: clampDiscoveryRadius(radiusMeters),
  });
  void persistCurrentDiscoveryPreference();
  return next;
}

export type CurrentLocationFailure =
  | DeviceLocationStage
  | "offline"
  | "accuracy"
  | "country"
  | "network";

export type CurrentLocationPreview =
  | {
      ok: true;
      fix: DeviceFix;
      resolved: ResolvedDeviceLocation;
      city: DiscoveryCityChoice;
    }
  | { ok: false; reason: CurrentLocationFailure };

export function currentLocationFailureMessage(reason: CurrentLocationFailure): string {
  switch (reason) {
    case "offline":
      return "You’re offline. Current location needs a connection.";
    case "insecure":
      return "Location needs a secure page. You can still choose a city.";
    case "unsupported":
      return "This browser can’t read location. You can still choose a city.";
    case "denied":
      return "Location permission is off. You can still choose a city.";
    case "timeout":
      return "Location took too long. You can still choose a city.";
    case "unavailable":
      return "The system location service didn’t return a position. You can still choose a city.";
    case "accuracy":
      return "This reading is too broad to choose a city. You can still search.";
    case "country":
      return "The reading didn’t match a discovery country. You can still choose a city.";
    case "network":
      return "The city lookup didn’t finish. You can still search.";
    default:
      return "This device location is unavailable. You can still choose a city.";
  }
}

let currentLocationInflight: Promise<CurrentLocationPreview> | null = null;
let currentLocationAccount: string | null = null;
let currentLocationGesture = false;
let currentLocationGeneration = 0;

async function previewCurrentLocationOnce(
  generation: number,
): Promise<CurrentLocationPreview> {
  const current = getDiscoveryLocationState();
  if (current.offline) {
    return { ok: false, reason: "offline" };
  }
  const report = await readDeviceFixReport();
  if (generation !== currentLocationGeneration) {
    return { ok: false, reason: "timeout" };
  }
  if (!report.ok) {
    return { ok: false, reason: report.stage };
  }
  if (
    !Number.isFinite(report.fix.accuracyMeters) ||
    report.fix.accuracyMeters <= 0 ||
    report.fix.accuracyMeters > CITY_LEVEL_ACCURACY_METERS
  ) {
    return { ok: false, reason: "accuracy" };
  }
  let resolved: ResolvedDeviceLocation;
  try {
    resolved = await resolveDeviceCountry(report.fix);
  } catch {
    return { ok: false, reason: "network" };
  }
  if (generation !== currentLocationGeneration) {
    return { ok: false, reason: "timeout" };
  }
  if (!resolved.countryCode || resolved.confidence !== "polygon") {
    return { ok: false, reason: resolved.countryCode ? "country" : "network" };
  }
  return {
    ok: true,
    fix: report.fix,
    resolved,
    city: {
      geonameId: resolved.placeId ?? 0,
      name: resolved.label ?? "Current location",
      admin1Name: null,
      countryCode: resolved.countryCode,
      countryName: null,
      timeZone: resolved.timeZone ?? "",
      latitude: report.fix.latitude,
      longitude: report.fix.longitude,
      matchedName: null,
    },
  };
}

/**
 * One shared device read for this account. A second tap joins a gesture read.
 * A user gesture does not join a background launch or resume read.
 */
export function previewCurrentLocation(
  options?: { gesture?: boolean },
): Promise<CurrentLocationPreview> {
  const gesture = options?.gesture === true;
  const account = discoveryAccountId();
  if (currentLocationInflight && currentLocationAccount === account) {
    if (!gesture || currentLocationGesture) return currentLocationInflight;
    currentLocationGeneration += 1;
    currentLocationInflight = null;
    void cancelNativeIosLocation();
  }
  currentLocationAccount = account;
  currentLocationGesture = gesture;
  const generation = currentLocationGeneration;
  const request = previewCurrentLocationOnce(generation).finally(() => {
    if (currentLocationInflight === request) {
      currentLocationInflight = null;
      currentLocationGesture = false;
    }
  });
  currentLocationInflight = request;
  return request;
}

export type ForegroundDiscoveryResult =
  | { status: "applied"; placeId: number | null }
  | { status: "kept" }
  | { status: "superseded" }
  | { status: "failed"; reason: CurrentLocationFailure };

type ForegroundDiscoverySnapshot = {
  pending: boolean;
  failure: CurrentLocationFailure | null;
};

let foregroundSnapshot: ForegroundDiscoverySnapshot = { pending: false, failure: null };
let foregroundRequest: Promise<ForegroundDiscoveryResult> | null = null;
const foregroundListeners = new Set<() => void>();

function publishForeground(next: ForegroundDiscoverySnapshot): void {
  if (foregroundSnapshot.pending === next.pending && foregroundSnapshot.failure === next.failure) return;
  foregroundSnapshot = next;
  for (const listener of foregroundListeners) listener();
}

export function subscribeForegroundDiscovery(listener: () => void): () => void {
  foregroundListeners.add(listener);
  return () => foregroundListeners.delete(listener);
}

export function getForegroundDiscoverySnapshot(): ForegroundDiscoverySnapshot {
  return foregroundSnapshot;
}

/** A startup read that failed without a denial. The empty state offers one retry. */
export function rememberForegroundDiscoveryFailure(reason: CurrentLocationFailure | null): void {
  publishForeground({ pending: foregroundSnapshot.pending, failure: reason });
}

export function resetForegroundDiscoveryForTests(): void {
  foregroundRequest = null;
  currentLocationInflight = null;
  currentLocationAccount = null;
  currentLocationGesture = false;
  currentLocationGeneration = 0;
  publishForeground({ pending: false, failure: null });
}

export const DISCOVERY_LOCATION_STAGE_TIMEOUTS = {
  resolveMs: RESOLVE_LOCATION_TIMEOUT_MS,
  persistMs: PREFERENCE_WRITE_TIMEOUT_MS,
} as const;

function foregroundChoiceOwns(accountAtStart: string | null, choiceAtStart: number): boolean {
  return discoveryAccountId() === accountAtStart && discoveryChoiceEpoch() === choiceAtStart;
}

/**
 * One foreground read from a user gesture. A second tap joins it.
 * A newer city choice or another account keeps its own discovery state.
 * Denied permission does not ask again.
 */
export function requestForegroundDiscovery(
  radiusMeters = DISCOVERY_DEFAULT_RADIUS_METERS
): Promise<ForegroundDiscoveryResult> {
  if (!deviceReadAllowed(getDiscoveryLocationState().permission)) {
    publishForeground({ pending: false, failure: "denied" });
    return Promise.resolve({ status: "failed", reason: "denied" });
  }
  if (foregroundRequest) return foregroundRequest;
  const accountAtStart = discoveryAccountId();
  const choiceAtStart = discoveryChoiceEpoch();
  publishForeground({ pending: true, failure: null });
  let failure: CurrentLocationFailure | null = null;
  foregroundRequest = resolveForegroundDiscovery(accountAtStart, choiceAtStart, radiusMeters)
    .then((result) => {
      failure = result.status === "failed" && result.reason !== "denied" ? result.reason : null;
      return result;
    })
    .finally(() => {
      foregroundRequest = null;
      publishForeground({ pending: false, failure });
    });
  return foregroundRequest;
}

async function resolveForegroundDiscovery(
  accountAtStart: string | null,
  choiceAtStart: number,
  radiusMeters: number
): Promise<ForegroundDiscoveryResult> {
  const preview = await previewCurrentLocation({ gesture: true });
  if (!foregroundChoiceOwns(accountAtStart, choiceAtStart)) return { status: "superseded" };
  if (!preview.ok) return { status: "failed", reason: preview.reason };
  const decision = explicitDeviceSelectionDecision(
    getDiscoveryLocationState(),
    preview.fix,
    preview.resolved
  );
  if (!foregroundChoiceOwns(accountAtStart, choiceAtStart)) return { status: "superseded" };
  if (decision === "keep-confirmed") return { status: "kept" };
  if (decision !== "apply") {
    return { status: "failed", reason: decision === "too-coarse" ? "accuracy" : "country" };
  }
  await commitDiscoverySelection({
    mode: "automatic",
    city: preview.city,
    radiusMeters,
    deviceFix: preview.fix,
    resolved: preview.resolved,
  });
  if (discoveryAccountId() !== accountAtStart) return { status: "superseded" };
  return { status: "applied", placeId: preview.resolved.placeId };
}

/**
 * One foreground check for automatic browsing. Denied, offline, manual, and
 * recent readings do not start another device or resolve request. An
 * equivalent reading stays on the current identity.
 */
export async function refreshForegroundDiscovery(): Promise<void> {
  const current = getDiscoveryLocationState();
  if (current.source !== "automatic" || current.offline || current.permission === "denied") return;
  if (!attemptIsDue(Date.now(), current.lastAttemptAt) && current.lastFix) return;
  const preview = await previewCurrentLocation();
  if (!preview.ok || getDiscoveryLocationState().source !== "automatic") return;
  applyDeviceFix(preview.fix, preview.resolved);
}

export async function commitDiscoverySelection(
  draft: DiscoverySelectionDraft
): Promise<DiscoveryLocationState> {
  const current = getDiscoveryLocationState();
  if (discoveryDraftIsIdle(draft, current)) return current;
  const radius = clampDiscoveryRadius(draft.radiusMeters);
  if (draft.mode === "legacy") return useLegacyDiscovery();
  if (draft.mode === "automatic" && draft.deviceFix && draft.resolved) {
    const applied = applyExplicitDeviceSelection(draft.deviceFix, draft.resolved, radius);
    if (applied.decision === "apply") void persistCurrentDiscoveryPreference();
    return applied.state;
  }
  if (draft.city) return selectDiscoveryCity(draft.city, radius);
  if (current.source === "legacy") return current;
  const next = setDiscoveryRadius(radius);
  if (
    (next.source === "manual" || next.source === "automatic") &&
    next.identity.center &&
    next.identity.timeZone
  ) {
    void persistCurrentDiscoveryPreference();
  }
  return next;
}

export function discoveryGateMessage(state: DiscoveryLocationState): string | null {
  if (state.basis === "unresolved" || state.identity.mode === "unset") {
    return "Choose a city to see what’s nearby.";
  }
  if (state.identity.mode === "international" && internationalDiscoveryClosed()) {
    return null;
  }
  if (state.identity.mode === "legacy" || GEOGRAPHIC_DISCOVERY_RPC_ENABLED) return null;
  return "This city is saved on this device. Posts for a chosen city are not open yet, so discovery here stays empty.";
}
