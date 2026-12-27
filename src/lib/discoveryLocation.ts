/**
 * One discovery-location lifecycle for the whole app.
 * Device GPS is not a profile residence and not proof that a manual city is
 * where the person lives. Manual browsing stays in force until automatic mode
 * is chosen again. There is no background tracking.
 */
import { supabase } from "./supabaseClient";
import { geographicLabOptIn, assertDisposableLabReady } from "./geographicLabGuard";
import {
  DISCOVERY_DEFAULT_RADIUS_METERS,
  discoveryCacheKey,
  legacyDiscoveryIdentity,
  normalizeDiscoveryIdentity,
  quantizeCenter,
  type DiscoveryIdentity,
} from "./discoveryIdentity";
import {
  beginDiscoveryBootstrap,
  decidePreferenceRestore,
  discoveryChoiceEpoch,
  finishDiscoveryBootstrap,
  noteDiscoveryChoice,
  resetDiscoveryBootstrapForTests,
  type LocalPreferenceStamp,
  type ServerDiscoveryPreference,
} from "./discoveryBootstrap";
import { GEOGRAPHIC_PRIVATE_CLIENT_ENABLED } from "./featureFlags";
import { publishDiscoveryIdentity } from "./discoveryRequest";
import type { CurrentLocationFailure } from "./discoveryLocationSelector";
import {
  readNativeIosFixReport,
  readNativeIosPermission,
  usesNativeIosLocation,
} from "./nativeIosLocation";

export const LOCATION_ATTEMPT_INTERVAL_MS = 10 * 60 * 1000;
/** Acquisition deadline after permission is already granted. Permission prompts are not timed. */
export const DEVICE_FIX_ACQUISITION_TIMEOUT_MS = 10_000;
export const MEANINGFUL_MOVEMENT_METERS = 1_500;
export const PREFERRED_ACCURACY_METERS = 1_000;
/** A Wi-Fi or city reading can name a country. It is not a background GPS fix. */
export const CITY_LEVEL_ACCURACY_METERS = 50_000;

export type LocationSource = "legacy" | "automatic" | "manual";
export type LocationPermission = "unknown" | "prompt" | "granted" | "denied";
export type LocationBasis = "inherited" | "chosen" | "unresolved";
export type CountryConfidence = "polygon" | "coast" | "none";

export type DeviceFix = {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: number;
};

export type DiscoveryLocationState = {
  source: LocationSource;
  basis: LocationBasis;
  permission: LocationPermission;
  identity: DiscoveryIdentity;
  label: string | null;
  offline: boolean;
  lastAttemptAt: number | null;
  lastFix: DeviceFix | null;
};

export type ResolvedDeviceLocation = {
  countryCode: string | null;
  confidence: CountryConfidence;
  timeZone: string | null;
  placeId: number | null;
  label: string | null;
};

const STORAGE_PREFIX = "echotoo.discovery.location.v2";
/** OS location permission is device-wide. Account switches must not forget a grant. */
const DEVICE_PERMISSION_KEY = "echotoo.discovery.location.permission.v1";

type DiscoveryStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

let accountId: string | null = null;
let accountBound = false;
let storageOverride: DiscoveryStorage | null = null;
const locationListeners = new Set<() => void>();

function inheritedState(): DiscoveryLocationState {
  return {
    source: "legacy",
    basis: "inherited",
    permission: "unknown",
    identity: legacyDiscoveryIdentity,
    label: null,
    offline: false,
    lastAttemptAt: null,
    lastFix: null,
  };
}

let state: DiscoveryLocationState = inheritedState();
let preferenceStamp: LocalPreferenceStamp = {
  classified: null,
  serverUpdatedAt: null,
  localChoiceAt: null,
};
let classifyEpoch = 0;

export type ConfirmedDeviceLocation = {
  identity: DiscoveryIdentity;
  label: string | null;
  fix: DeviceFix;
};

/** Last location that came from a confirmed device reading. Not a manual city or inherited Addis. */
let confirmedDevice: ConfirmedDeviceLocation | null = null;

export function getConfirmedDeviceLocation(): ConfirmedDeviceLocation | null {
  return confirmedDevice;
}

export function restoreConfirmedDeviceLocation(): DiscoveryLocationState | null {
  if (!confirmedDevice) return null;
  return commit({
    ...state,
    source: "automatic",
    basis: "chosen",
    identity: confirmedDevice.identity,
    label: confirmedDevice.label,
    lastFix: confirmedDevice.fix,
    offline: false,
  });
}

let reading: Promise<DeviceFix | null> | null = null;
let lifecycleAttached = false;

export function getDiscoveryLocationState(): DiscoveryLocationState {
  return state;
}

export function subscribeDiscoveryLocation(listener: () => void): () => void {
  locationListeners.add(listener);
  return () => locationListeners.delete(listener);
}

function emitLocation(): void {
  for (const listener of locationListeners) listener();
}

function browserStorage(): DiscoveryStorage | null {
  if (storageOverride) return storageOverride;
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

function storageKey(): string {
  return `${STORAGE_PREFIX}:${accountId ?? "guest"}`;
}

export function setDiscoveryStorageForTests(storage: DiscoveryStorage | null): void {
  storageOverride = storage;
}

function readStoredDevicePermission(): LocationPermission | null {
  const raw = browserStorage()?.getItem(DEVICE_PERMISSION_KEY);
  if (raw === "granted" || raw === "denied") return raw;
  return null;
}

function persistDevicePermission(permission: LocationPermission): void {
  if (permission !== "granted" && permission !== "denied") return;
  browserStorage()?.setItem(DEVICE_PERMISSION_KEY, permission);
}

/** Keep a decided OS permission across guest → account switches and reloads. */
function applyRememberedDevicePermission(): void {
  if (state.permission === "granted" || state.permission === "denied") {
    persistDevicePermission(state.permission);
    return;
  }
  const stored = readStoredDevicePermission();
  if (!stored) return;
  state = { ...state, permission: stored };
}

export function setDiscoveryAccount(userId: string | null): DiscoveryLocationState {
  const next = userId ?? null;
  if (accountBound && next === accountId) return state;
  accountBound = true;
  accountId = next;
  state = inheritedState();
  preferenceStamp = { classified: null, serverUpdatedAt: null, localChoiceAt: null };
  reading = null;
  if (!GEOGRAPHIC_PRIVATE_CLIENT_ENABLED) {
    restoreDiscoveryLocation();
    applyRememberedDevicePermission();
    emitLocation();
    return state;
  }
  applyRememberedDevicePermission();
  beginDiscoveryBootstrap();
  const epoch = ++classifyEpoch;
  void classifyDiscoveryAccount(next, epoch);
  return state;
}

export function haversineMeters(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number }
): number {
  const earth = 6_371_000;
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function readingIsUseful(fix: DeviceFix): boolean {
  return (
    Number.isFinite(fix.accuracyMeters) &&
    fix.accuracyMeters > 0 &&
    fix.accuracyMeters <= PREFERRED_ACCURACY_METERS
  );
}

export function readingMovesDiscovery(previous: DeviceFix | null, next: DeviceFix): boolean {
  if (!previous) return true;
  return haversineMeters(previous, next) >= MEANINGFUL_MOVEMENT_METERS;
}

export function attemptIsDue(now: number, lastAttemptAt: number | null): boolean {
  if (lastAttemptAt == null) return true;
  return now - lastAttemptAt >= LOCATION_ATTEMPT_INTERVAL_MS;
}

function rememberConfirmedDevice(next: DiscoveryLocationState): void {
  if (next.source !== "automatic" || next.basis !== "chosen" || !next.lastFix) return;
  confirmedDevice = {
    identity: next.identity,
    label: next.label,
    fix: next.lastFix,
  };
}

function commit(next: DiscoveryLocationState): DiscoveryLocationState {
  state = next;
  rememberConfirmedDevice(next);
  publishDiscoveryIdentity(next.identity);
  persistDiscoveryLocation(next);
  emitLocation();
  return state;
}

export function persistDiscoveryLocation(value: DiscoveryLocationState): void {
  const storage = browserStorage();
  if (!storage) return;
  persistDevicePermission(value.permission);
  const stored = {
    source: value.source,
    basis: value.basis,
    permission: value.permission,
    identity: value.identity,
    label: value.label,
    lastAttemptAt: value.lastAttemptAt,
    lastFix: value.lastFix,
    confirmedDevice,
    preferenceStamp,
  };
  storage.setItem(storageKey(), JSON.stringify(stored));
}

export function restoreDiscoveryLocation(): DiscoveryLocationState {
  const storage = browserStorage();
  if (!storage) {
    emitLocation();
    return state;
  }
  const raw = storage.getItem(storageKey());
  if (!raw) {
    applyRememberedDevicePermission();
    publishDiscoveryIdentity(state.identity);
    emitLocation();
    return state;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DiscoveryLocationState>;
    if (!parsed.identity || !parsed.source) return state;
    state = {
      source: parsed.source,
      basis: parsed.basis ?? (parsed.source === "legacy" ? "inherited" : "chosen"),
      permission: parsed.permission ?? "unknown",
      identity: normalizeDiscoveryIdentity(parsed.identity),
      label: parsed.label ?? null,
      offline: false,
      lastAttemptAt: parsed.lastAttemptAt ?? null,
      lastFix: parsed.lastFix ?? null,
    };
    const savedDevice = (parsed as { confirmedDevice?: ConfirmedDeviceLocation | null }).confirmedDevice;
    confirmedDevice =
      savedDevice?.identity && savedDevice.fix ? savedDevice : null;
    applyRememberedDevicePermission();
    const savedStamp = (parsed as { preferenceStamp?: LocalPreferenceStamp }).preferenceStamp;
    preferenceStamp = {
      classified: savedStamp?.classified ?? null,
      serverUpdatedAt: savedStamp?.serverUpdatedAt ?? null,
      localChoiceAt: savedStamp?.localChoiceAt ?? null,
    };
    publishDiscoveryIdentity(state.identity);
  } catch {
    state = inheritedState();
    confirmedDevice = null;
  }
  emitLocation();
  return state;
}

export function useLegacyDiscovery(serverUpdatedAt: string | null = null): DiscoveryLocationState {
  preferenceStamp = {
    classified: "legacy",
    serverUpdatedAt,
    localChoiceAt: null,
  };
  return commit({
    ...state,
    source: "legacy",
    basis: "inherited",
    identity: legacyDiscoveryIdentity,
    label: null,
    offline: false,
  });
}

export function useManualDiscovery(input: {
  countryCode: string;
  latitude: number;
  longitude: number;
  placeId: number;
  timeZone: string;
  label: string;
  radiusMeters?: number;
}, options?: { fromServer?: boolean; serverUpdatedAt?: string | null }): DiscoveryLocationState {
  if (options?.fromServer) {
    preferenceStamp = {
      classified: "chosen",
      serverUpdatedAt: options.serverUpdatedAt ?? null,
      localChoiceAt: null,
      choicePending: false,
    };
  } else {
    noteDiscoveryChoice();
    preferenceStamp = {
      classified: "chosen",
      serverUpdatedAt: preferenceStamp.serverUpdatedAt,
      localChoiceAt: Date.now(),
      choicePending: true,
    };
  }
  const country = input.countryCode.trim().toUpperCase();
  const identity = normalizeDiscoveryIdentity({
    version: 1,
    mode: country === "ET" ? "ethiopia" : "international",
    countryCode: country,
    center: { latitude: input.latitude, longitude: input.longitude },
    radiusMeters: input.radiusMeters ?? DISCOVERY_DEFAULT_RADIUS_METERS,
    placeId: input.placeId,
    timeZone: input.timeZone,
  });
  return commit({
    ...state,
    source: "manual",
    basis: "chosen",
    identity,
    label: input.label,
    offline: false,
  });
}

export function setDiscoveryRadius(radiusMeters: number): DiscoveryLocationState {
  if (state.source === "legacy" || state.identity.mode === "legacy" || state.identity.mode === "unset") {
    return state;
  }
  const identity = normalizeDiscoveryIdentity({
    ...state.identity,
    radiusMeters,
  });
  noteDiscoveryChoice();
  preferenceStamp = {
    classified: "chosen",
    serverUpdatedAt: preferenceStamp.serverUpdatedAt,
    localChoiceAt: Date.now(),
    choicePending: true,
  };
  return commit({ ...state, identity });
}

export function notePermission(permission: LocationPermission): DiscoveryLocationState {
  state = { ...state, permission };
  persistDevicePermission(permission);
  const inheritedPlaceholder = state.basis === "inherited" && state.identity.mode === "legacy";
  if (permission === "denied" && !inheritedPlaceholder) persistDiscoveryLocation(state);
  emitLocation();
  return state;
}

export type InitialDiscoveryStep = "restore" | "resolve" | "prompt" | "fallback";

/** Confirmed storage wins. Unknown permission asks the OS once. Denial never prompts again. */
export function decideInitialDiscovery(input: {
  confirmed: boolean;
  permission: LocationPermission;
}): InitialDiscoveryStep {
  if (input.confirmed) return "restore";
  if (input.permission === "denied") return "fallback";
  return "resolve";
}

/** Reads a permission that was already decided. It does not prompt. */
export async function readDevicePermission(): Promise<LocationPermission> {
  applyRememberedDevicePermission();
  if (state.permission === "denied") return "denied";
  if (usesNativeIosLocation()) {
    const native = await readNativeIosPermission();
    if (native === "granted" || native === "denied") notePermission(native);
    return native === "unknown" ? state.permission : native;
  }
  const permissions = typeof navigator === "undefined" ? undefined : navigator.permissions;
  if (!permissions?.query) {
    return state.permission === "granted" ? "granted" : state.permission;
  }
  try {
    const status = await permissions.query({ name: "geolocation" });
    if (status.state === "granted") {
      notePermission("granted");
      return "granted";
    }
    if (status.state === "denied") {
      notePermission("denied");
      return "denied";
    }
    // iOS WKWebView often reports "prompt" after the user already allowed
    // location. Android keeps a real grant. Either way, do not ask again.
    if (state.permission === "granted") return "granted";
    return "unknown";
  } catch {
    applyRememberedDevicePermission();
    return state.permission;
  }
}

export function noteOffline(offline: boolean): void {
  state = { ...state, offline };
  emitLocation();
}

export function shouldAcceptResolvedFix(
  current: DiscoveryIdentity,
  previousFix: DeviceFix | null,
  fix: DeviceFix,
  resolved: ResolvedDeviceLocation
): "keep" | "apply" {
  if (!readingIsUseful(fix)) return "keep";
  const confident =
    resolved.confidence === "polygon" &&
    Boolean(resolved.countryCode) &&
    fix.accuracyMeters <= PREFERRED_ACCURACY_METERS;
  if (!confident) {
    if (!resolved.countryCode || resolved.countryCode !== current.countryCode) return "keep";
    return readingMovesDiscovery(previousFix, fix) ? "apply" : "keep";
  }
  if (resolved.countryCode !== current.countryCode) return "apply";
  return readingMovesDiscovery(previousFix, fix) ? "apply" : "keep";
}

/**
 * Apply one device reading. A coastal or border reading cannot change country.
 * A confident country change is kept even when the move is under 1.5 km.
 * Manual mode ignores the device until automatic mode is chosen again.
 */
export function applyDeviceFix(
  fix: DeviceFix,
  resolved: ResolvedDeviceLocation,
  radiusMeters = state.identity.radiusMeters ?? DISCOVERY_DEFAULT_RADIUS_METERS
): DiscoveryLocationState {
  if (state.source !== "automatic") return state;
  const previousFix = state.lastFix;
  const decision = shouldAcceptResolvedFix(state.identity, previousFix, fix, resolved);
  if (decision === "keep" || !resolved.countryCode) {
    state = { ...state, lastAttemptAt: fix.capturedAt };
    emitLocation();
    return state;
  }
  const center = quantizeCenter({ latitude: fix.latitude, longitude: fix.longitude });
  const identity = normalizeDiscoveryIdentity({
    version: 1,
    mode: resolved.countryCode === "ET" ? "ethiopia" : "international",
    countryCode: resolved.countryCode,
    center,
    radiusMeters,
    placeId: resolved.placeId,
    timeZone: resolved.timeZone,
  });
  return commit({
    ...state,
    source: "automatic",
    basis: "chosen",
    identity,
    label: resolved.label,
    lastAttemptAt: fix.capturedAt,
    lastFix: fix,
  });
}

/** One automatic commit. Sets the source without publishing a second identity. */
export function commitAutomaticDiscovery(
  fix: DeviceFix,
  resolved: ResolvedDeviceLocation,
  radiusMeters: number
): DiscoveryLocationState {
  state = { ...state, source: "automatic" };
  return applyDeviceFix(fix, resolved, radiusMeters);
}

export function beginAutomaticDiscovery(): DiscoveryLocationState {
  state = { ...state, source: "automatic" };
  emitLocation();
  return state;
}

export function requestDeviceFix(
  read: () => Promise<DeviceFix | null>,
  now = Date.now(),
  options?: { force?: boolean }
): Promise<DeviceFix | null> {
  if (state.source !== "automatic") return Promise.resolve(null);
  if (state.offline) return Promise.resolve(null);
  if (state.permission === "denied") return Promise.resolve(null);
  if (!options?.force && !attemptIsDue(now, state.lastAttemptAt) && state.lastFix) {
    return Promise.resolve(state.lastFix);
  }
  if (reading) return reading;
  state = { ...state, lastAttemptAt: now };
  reading = read()
    .catch(() => null)
    .finally(() => {
      reading = null;
    });
  return reading;
}

export function attachDiscoveryLifecycle(input: {
  subscribeResume: (onResume: () => void) => () => void;
  readFix: () => Promise<DeviceFix | null>;
  /** Resolves and applies a due automatic reading. Skips the raw read. */
  onForeground?: () => void;
}): () => void {
  if (lifecycleAttached) return () => undefined;
  lifecycleAttached = true;
  restoreDiscoveryLocation();
  const stop = input.subscribeResume(() => {
    if (input.onForeground) {
      input.onForeground();
      return;
    }
    if (state.source !== "automatic") return;
    void requestDeviceFix(input.readFix);
  });
  return () => {
    lifecycleAttached = false;
    stop();
  };
}

export type DeviceLocationStage =
  | "unsupported"
  | "insecure"
  | "denied"
  | "unavailable"
  | "timeout";

export type DeviceFixReport =
  | { ok: true; fix: DeviceFix }
  | { ok: false; stage: DeviceLocationStage };

/**
 * An explicit Current Location choice may use a city-level polygon reading.
 * A coarser reading does not replace a confirmed precise fix. Background
 * updates still use the 1 km rule in shouldAcceptResolvedFix.
 */
export function explicitDeviceSelectionDecision(
  current: DiscoveryLocationState,
  fix: DeviceFix,
  resolved: ResolvedDeviceLocation
): "apply" | "keep-confirmed" | "too-coarse" | "unresolved" {
  if (!resolved.countryCode || resolved.confidence !== "polygon") return "unresolved";
  if (
    !Number.isFinite(fix.accuracyMeters) ||
    fix.accuracyMeters <= 0 ||
    fix.accuracyMeters > CITY_LEVEL_ACCURACY_METERS
  ) {
    return "too-coarse";
  }
  const precise =
    current.source === "automatic" &&
    current.basis === "chosen" &&
    current.lastFix != null &&
    current.lastFix.accuracyMeters > 0 &&
    current.lastFix.accuracyMeters <= PREFERRED_ACCURACY_METERS;
  if (precise && fix.accuracyMeters > PREFERRED_ACCURACY_METERS) return "keep-confirmed";
  return "apply";
}

export function applyExplicitDeviceSelection(
  fix: DeviceFix,
  resolved: ResolvedDeviceLocation,
  radiusMeters: number
): { state: DiscoveryLocationState; decision: ReturnType<typeof explicitDeviceSelectionDecision> } {
  const decision = explicitDeviceSelectionDecision(state, fix, resolved);
  if (decision !== "apply" || !resolved.countryCode) return { state, decision };
  noteDiscoveryChoice();
  preferenceStamp = {
    classified: "chosen",
    serverUpdatedAt: preferenceStamp.serverUpdatedAt,
    localChoiceAt: Date.now(),
    choicePending: true,
  };
  const center = quantizeCenter({ latitude: fix.latitude, longitude: fix.longitude });
  const identity = normalizeDiscoveryIdentity({
    version: 1,
    mode: resolved.countryCode === "ET" ? "ethiopia" : "international",
    countryCode: resolved.countryCode,
    center,
    radiusMeters,
    placeId: resolved.placeId,
    timeZone: resolved.timeZone,
  });
  return {
    decision,
    state: commit({
      ...state,
      source: "automatic",
      basis: "chosen",
      identity,
      label: resolved.label,
      lastAttemptAt: fix.capturedAt,
      lastFix: fix,
    }),
  };
}

export function readDeviceFixReport(options?: {
  highAccuracy?: boolean;
  maximumAgeMs?: number;
}): Promise<DeviceFixReport> {
  if (usesNativeIosLocation()) {
    return readNativeIosFixReport(options).then((report) => {
      if (report.ok) notePermission("granted");
      else if (report.stage === "denied") notePermission("denied");
      return report;
    });
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.resolve({ ok: false, stage: "unsupported" });
  }
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return Promise.resolve({ ok: false, stage: "insecure" });
  }
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (report: DeviceFixReport) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(report);
    };
    // Do not start this clock while the user may still be answering the OS prompt.
    if (state.permission === "granted") {
      timer = setTimeout(() => finish({ ok: false, stage: "timeout" }), DEVICE_FIX_ACQUISITION_TIMEOUT_MS);
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        notePermission("granted");
        finish({
          ok: true,
          fix: {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: position.coords.accuracy,
            capturedAt: Date.now(),
          },
        });
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          notePermission("denied");
          finish({ ok: false, stage: "denied" });
          return;
        }
        if (error.code === error.TIMEOUT) {
          finish({ ok: false, stage: "timeout" });
          return;
        }
        finish({ ok: false, stage: "unavailable" });
      },
      {
        enableHighAccuracy: options?.highAccuracy === true,
        maximumAge: options?.maximumAgeMs ?? 60_000,
        timeout: 8_000,
      }
    );
  });
}

export function readDeviceFix(): Promise<DeviceFix | null> {
  return readDeviceFixReport().then((report) => (report.ok ? report.fix : null));
}

export function markDiscoveryUnresolved(): DiscoveryLocationState {
  const identity = normalizeDiscoveryIdentity({
    version: 1,
    mode: "unset",
    countryCode: null,
    center: null,
    radiusMeters: null,
    placeId: null,
    timeZone: null,
  });
  return commit({
    ...state,
    source: "automatic",
    basis: "unresolved",
    identity,
    label: null,
  });
}

function unsetIdentity(): DiscoveryIdentity {
  return normalizeDiscoveryIdentity({
    version: 1,
    mode: "unset",
    countryCode: null,
    center: null,
    radiusMeters: null,
    placeId: null,
    timeZone: null,
  });
}

function holdDiscoveryIdentity(): void {
  const identity = unsetIdentity();
  state = { ...inheritedState(), basis: "unresolved", identity };
  publishDiscoveryIdentity(identity);
  emitLocation();
}

function publishUnresolved(): DiscoveryLocationState {
  preferenceStamp = {
    classified: "unresolved",
    serverUpdatedAt: null,
    localChoiceAt: null,
  };
  const permission = state.permission;
  state = { ...inheritedState(), permission, basis: "unresolved", identity: unsetIdentity() };
  publishDiscoveryIdentity(state.identity);
  persistDiscoveryLocation(state);
  emitLocation();
  return state;
}

type StartupLocationFix =
  | { ok: true; fix: DeviceFix; resolved: ResolvedDeviceLocation }
  | { ok: false; reason: CurrentLocationFailure };

async function defaultStartupLocationFix(): Promise<StartupLocationFix> {
  const { previewCurrentLocation } = await import("./discoveryLocationSelector");
  const preview = await previewCurrentLocation();
  if (!preview.ok) return preview;
  return { ok: true, fix: preview.fix, resolved: preview.resolved };
}

let startupLocationFix: () => Promise<StartupLocationFix> = defaultStartupLocationFix;

export function setStartupLocationFixForTests(next: (() => Promise<StartupLocationFix>) | null): void {
  startupLocationFix = next ?? defaultStartupLocationFix;
}

function carrySavedPermission(saved: PeekedDiscovery | null): void {
  const permission = saved?.state.permission;
  if (permission === "granted" || permission === "denied") {
    state = { ...state, permission };
    persistDevicePermission(permission);
    return;
  }
  applyRememberedDevicePermission();
}

/** Keep browsing available when location is denied or the first reading misses. */
function keepBrowsingWithoutDeviceFix(): void {
  if (state.source === "manual" && state.basis === "chosen") return;
  useLegacyDiscovery();
}

/**
 * No confirmed city. First launch asks the OS/browser once, including for a
 * guest. A grant resolves through the shared reader. Denial does not prompt
 * again and does not block the feed. A temporary miss can be retried later.
 * Nothing here writes a public profile city.
 */
export async function settleUnresolvedDiscovery(epoch: number): Promise<void> {
  if (epoch !== classifyEpoch) return;
  if (state.source === "manual" && state.basis === "chosen") {
    finishDiscoveryBootstrap("ready");
    return;
  }
  const permission = await readDevicePermission();
  if (epoch !== classifyEpoch) return;
  const step = decideInitialDiscovery({ confirmed: false, permission });
  if (step === "fallback") {
    notePermission("denied");
    keepBrowsingWithoutDeviceFix();
    finishDiscoveryBootstrap("ready");
    return;
  }
  const preview = await startupLocationFix();
  if (
    epoch !== classifyEpoch ||
    state.source === "manual" ||
    state.basis === "chosen"
  ) {
    if (epoch === classifyEpoch) finishDiscoveryBootstrap("ready");
    return;
  }
  if (!preview.ok) {
    const { rememberForegroundDiscoveryFailure } = await import("./discoveryLocationSelector");
    if (preview.reason === "denied") {
      notePermission("denied");
      rememberForegroundDiscoveryFailure(null);
    } else {
      rememberForegroundDiscoveryFailure(preview.reason);
    }
    keepBrowsingWithoutDeviceFix();
    finishDiscoveryBootstrap("ready");
    return;
  }
  beginAutomaticDiscovery();
  const applied = applyExplicitDeviceSelection(
    preview.fix,
    preview.resolved,
    DISCOVERY_DEFAULT_RADIUS_METERS
  );
  if (applied.decision !== "apply") keepBrowsingWithoutDeviceFix();
  finishDiscoveryBootstrap("ready");
}

type PeekedDiscovery = {
  state: DiscoveryLocationState;
  stamp: LocalPreferenceStamp;
  confirmedDevice: ConfirmedDeviceLocation | null;
};

function peekStoredDiscovery(): PeekedDiscovery | null {
  const storage = browserStorage();
  const raw = storage?.getItem(storageKey());
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DiscoveryLocationState> & {
      preferenceStamp?: LocalPreferenceStamp;
      confirmedDevice?: ConfirmedDeviceLocation | null;
    };
    if (!parsed.identity || !parsed.source) return null;
    return {
      state: {
        source: parsed.source,
        basis: parsed.basis ?? (parsed.source === "legacy" ? "inherited" : "chosen"),
        permission: parsed.permission ?? "unknown",
        identity: normalizeDiscoveryIdentity(parsed.identity),
        label: parsed.label ?? null,
        offline: false,
        lastAttemptAt: parsed.lastAttemptAt ?? null,
        lastFix: parsed.lastFix ?? null,
      },
      stamp: {
        classified: parsed.preferenceStamp?.classified ?? null,
        serverUpdatedAt: parsed.preferenceStamp?.serverUpdatedAt ?? null,
        localChoiceAt: parsed.preferenceStamp?.localChoiceAt ?? null,
        choicePending:
          parsed.preferenceStamp?.choicePending === true ||
          (parsed.preferenceStamp?.classified === "chosen" &&
            parsed.preferenceStamp?.serverUpdatedAt == null),
      },
      confirmedDevice:
        parsed.confirmedDevice?.identity && parsed.confirmedDevice.fix
          ? parsed.confirmedDevice
          : null,
    };
  } catch {
    return null;
  }
}

function stampFromPeek(saved: PeekedDiscovery | null): LocalPreferenceStamp {
  if (!saved) return { classified: null, serverUpdatedAt: null, localChoiceAt: null };
  if (saved.stamp.classified) return saved.stamp;
  if (
    saved.state.basis === "chosen" ||
    (saved.state.identity.mode !== "legacy" && saved.state.identity.mode !== "unset")
  ) {
    return {
      classified: "chosen",
      serverUpdatedAt: null,
      localChoiceAt: saved.stamp.localChoiceAt,
      choicePending: true,
    };
  }
  if (saved.state.identity.mode === "legacy") {
    return { classified: "legacy", serverUpdatedAt: null, localChoiceAt: null };
  }
  return saved.stamp;
}

function applyPeeked(peeked: PeekedDiscovery): DiscoveryLocationState {
  preferenceStamp = peeked.stamp;
  confirmedDevice = peeked.confirmedDevice;
  return commit(peeked.state);
}

async function fetchMyDiscoveryPreference(): Promise<ServerDiscoveryPreference | null> {
  if (geographicLabOptIn()) await assertDisposableLabReady();
  const { data, error } = await supabase.rpc("get_my_discovery_preference");
  if (error) throw error;
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const origin = row.origin === "chosen" ? "chosen" : row.origin === "legacy_addis" ? "legacy_addis" : null;
  if (!origin) return null;
  return {
    origin,
    mode: row.mode === "manual" ? "manual" : "auto",
    countryCode: row.country_code == null ? null : String(row.country_code),
    placeId: row.place_id == null ? null : Number(row.place_id),
    radiusMeters: row.radius_m == null ? null : Number(row.radius_m),
    timeZone: row.timezone == null ? null : String(row.timezone),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    updatedAt: row.updated_at == null ? null : String(row.updated_at),
    placeName: row.place_name == null ? null : String(row.place_name),
  };
}

function applyServerPreference(preference: ServerDiscoveryPreference & { placeName?: string | null }): void {
  if (
    preference.origin === "legacy_addis" ||
    preference.latitude == null ||
    preference.longitude == null ||
    !preference.countryCode
  ) {
    useLegacyDiscovery(preference.updatedAt);
    return;
  }
  const input = {
    countryCode: preference.countryCode,
    latitude: preference.latitude,
    longitude: preference.longitude,
    placeId: preference.placeId ?? 0,
    timeZone: preference.timeZone || "Africa/Addis_Ababa",
    label: preference.placeName || preference.countryCode,
    radiusMeters: preference.radiusMeters ?? undefined,
  };
  if (preference.mode === "auto") {
    preferenceStamp = {
      classified: "chosen",
      serverUpdatedAt: preference.updatedAt,
      localChoiceAt: null,
      choicePending: false,
    };
    const ownFix = state.source === "automatic" && state.lastFix != null && state.identity.center != null;
    if (ownFix) {
      const radius = preference.radiusMeters ?? state.identity.radiusMeters ?? DISCOVERY_DEFAULT_RADIUS_METERS;
      const nextIdentity = normalizeDiscoveryIdentity({
        ...state.identity,
        radiusMeters: radius,
      });
      if (discoveryCacheKey(nextIdentity) === discoveryCacheKey(state.identity)) {
        persistDiscoveryLocation(state);
        return;
      }
      commit({
        ...state,
        source: "automatic",
        basis: "chosen",
        identity: nextIdentity,
      });
      return;
    }
    const country = preference.countryCode.trim().toUpperCase();
    commit({
      ...state,
      source: "automatic",
      basis: "chosen",
      label: input.label,
      offline: false,
      identity: normalizeDiscoveryIdentity({
        version: 1,
        mode: country === "ET" ? "ethiopia" : "international",
        countryCode: country,
        center: { latitude: preference.latitude, longitude: preference.longitude },
        radiusMeters: preference.radiusMeters ?? DISCOVERY_DEFAULT_RADIUS_METERS,
        placeId: preference.placeId,
        timeZone: input.timeZone,
      }),
    });
    return;
  }
  useManualDiscovery(input, { fromServer: true, serverUpdatedAt: preference.updatedAt });
}

async function classifyDiscoveryAccount(userId: string | null, epoch: number): Promise<void> {
  const saved = peekStoredDiscovery();
  holdDiscoveryIdentity();
  if (userId == null) {
    if (epoch !== classifyEpoch) return;
    const guestStamp = stampFromPeek(saved);
    if (
      saved &&
      (guestStamp.classified === "chosen" || guestStamp.classified === "legacy")
    ) {
      applyPeeked({ ...saved, stamp: guestStamp });
      finishDiscoveryBootstrap("ready");
      return;
    }
    carrySavedPermission(saved);
    await settleUnresolvedDiscovery(epoch);
    return;
  }
  const choiceEpochAtStart = discoveryChoiceEpoch();
  let requestFailed = false;
  let preference: ServerDiscoveryPreference | null = null;
  try {
    preference = await fetchMyDiscoveryPreference();
  } catch {
    requestFailed = true;
  }
  if (epoch !== classifyEpoch) return;
  const decision = decidePreferenceRestore({
    requestFailed,
    preference,
    local: stampFromPeek(saved),
    choiceEpochAtStart,
    choiceEpochNow: discoveryChoiceEpoch(),
  });
  if (decision.action === "keep-local" && saved) {
    applyPeeked({ ...saved, stamp: stampFromPeek(saved) });
    finishDiscoveryBootstrap("ready");
    if (stampFromPeek(saved).choicePending && pendingPreferenceRecovery) {
      void pendingPreferenceRecovery();
    }
    return;
  }
  if (decision.action === "failed") {
    finishDiscoveryBootstrap("failed");
    return;
  }
  if (decision.action === "unresolved" || decision.action === "keep-local") {
    carrySavedPermission(saved);
    await settleUnresolvedDiscovery(epoch);
    return;
  }
  applyServerPreference(decision.preference);
  finishDiscoveryBootstrap("ready");
}

let resumeReconcile: Promise<void> | null = null;
let pendingPreferenceRecovery: (() => Promise<void>) | null = null;
let resetPreferenceSync: (() => void) | null = null;

/** Registered by the preference sync module. Absent in tests that do not load it. */
export function registerPendingPreferenceRecovery(recover: (() => Promise<void>) | null): void {
  pendingPreferenceRecovery = recover;
}

export function registerPreferenceSyncReset(reset: (() => void) | null): void {
  resetPreferenceSync = reset;
}

/**
 * A successful preference write for the choice that is still current.
 * A newer choice keeps its pending flag. The epoch bump fences a read that
 * started before this acknowledgment.
 */
export function acknowledgeDiscoveryPreferenceWrite(input?: {
  choiceEpoch?: number;
  serverUpdatedAt?: string | null;
}): boolean {
  const expected = input?.choiceEpoch ?? discoveryChoiceEpoch();
  if (expected !== discoveryChoiceEpoch()) return false;
  noteDiscoveryChoice();
  preferenceStamp = {
    ...preferenceStamp,
    choicePending: false,
    serverUpdatedAt: input?.serverUpdatedAt ?? preferenceStamp.serverUpdatedAt,
  };
  persistDiscoveryLocation(state);
  return true;
}

/** A confirmed rejection keeps the local city and stops protecting that pending write. */
export function releaseRejectedDiscoveryPreference(choiceEpoch?: number): boolean {
  const expected = choiceEpoch ?? discoveryChoiceEpoch();
  if (expected !== discoveryChoiceEpoch()) return false;
  if (!preferenceStamp.choicePending) return false;
  preferenceStamp = { ...preferenceStamp, choicePending: false };
  persistDiscoveryLocation(state);
  return true;
}

export function discoveryAccountId(): string | null {
  return accountId;
}

export async function readMyDiscoveryPreference(): Promise<ServerDiscoveryPreference | null> {
  return fetchMyDiscoveryPreference();
}

export function applyServerDiscoveryPreference(preference: ServerDiscoveryPreference): void {
  applyServerPreference(preference);
}

export type DiscoveryPreferenceWrite = {
  mode: "manual" | "auto";
  countryCode: string;
  placeId: number | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  timeZone: string;
};

export async function writeMyDiscoveryPreference(
  intent: DiscoveryPreferenceWrite
): Promise<ServerDiscoveryPreference | null> {
  if (geographicLabOptIn()) await assertDisposableLabReady();
  const { data, error } = await supabase.rpc("set_my_discovery_preference", {
    p_mode: intent.mode,
    p_country_code: intent.countryCode,
    p_place_id: intent.placeId,
    p_longitude: intent.longitude,
    p_latitude: intent.latitude,
    p_radius_m: intent.radiusMeters,
    p_timezone: intent.timeZone,
    p_accuracy_m: null,
    p_home_place_id: null,
  });
  if (error) throw error;
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const origin = row.origin === "chosen" ? "chosen" : row.origin === "legacy_addis" ? "legacy_addis" : null;
  if (!origin) return null;
  return {
    origin,
    mode: row.mode === "manual" ? "manual" : "auto",
    countryCode: row.country_code == null ? null : String(row.country_code),
    placeId: row.place_id == null ? null : Number(row.place_id),
    radiusMeters: row.radius_m == null ? null : Number(row.radius_m),
    timeZone: row.timezone == null ? null : String(row.timezone),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    updatedAt: row.updated_at == null ? null : String(row.updated_at),
    placeName: row.place_name == null ? null : String(row.place_name),
  };
}

/**
 * One authenticated read of the existing preference RPC.
 * Overlapping callers share the request. A manual or pending local choice
 * is applied before any later automatic GPS read.
 */
export function reconcileDiscoveryPreferenceOnResume(): Promise<void> {
  if (!GEOGRAPHIC_PRIVATE_CLIENT_ENABLED || !accountId) return Promise.resolve();
  if (resumeReconcile) return resumeReconcile;
  const run = reconcileDiscoveryPreferenceBody().finally(() => {
    resumeReconcile = null;
  });
  resumeReconcile = run;
  return run;
}

async function reconcileDiscoveryPreferenceBody(): Promise<void> {
  const accountEpoch = classifyEpoch;
  const choiceAtStart = discoveryChoiceEpoch();
  if (accountEpoch !== classifyEpoch || !accountId) return;
  if (preferenceStamp.choicePending && pendingPreferenceRecovery) {
    await pendingPreferenceRecovery();
    return;
  }
  let requestFailed = false;
  let preference: ServerDiscoveryPreference | null = null;
  try {
    preference = await fetchMyDiscoveryPreference();
  } catch {
    requestFailed = true;
  }
  if (accountEpoch !== classifyEpoch || !accountId) return;
  const decision = decidePreferenceRestore({
    requestFailed,
    preference,
    local: preferenceStamp,
    choiceEpochAtStart: choiceAtStart,
    choiceEpochNow: discoveryChoiceEpoch(),
  });
  if (decision.action !== "apply-server") return;
  applyServerPreference(decision.preference);
}

export function readDiscoveryPreferenceStamp(): LocalPreferenceStamp {
  return { ...preferenceStamp };
}

export function retryDiscoveryPreference(): void {
  if (!GEOGRAPHIC_PRIVATE_CLIENT_ENABLED) return;
  beginDiscoveryBootstrap();
  const epoch = ++classifyEpoch;
  void classifyDiscoveryAccount(accountId, epoch);
}

export function resetDiscoveryLocationForTests(): void {
  const storage = browserStorage();
  if (storage) {
    storage.removeItem(storageKey());
    storage.removeItem(DEVICE_PERMISSION_KEY);
  }
  accountId = null;
  accountBound = false;
  classifyEpoch = 0;
  preferenceStamp = { classified: null, serverUpdatedAt: null, localChoiceAt: null, choicePending: false };
  resumeReconcile = null;
  resetPreferenceSync?.();
  state = inheritedState();
  confirmedDevice = null;
  reading = null;
  lifecycleAttached = false;
  startupLocationFix = defaultStartupLocationFix;
  resetDiscoveryBootstrapForTests();
  finishDiscoveryBootstrap("ready");
  emitLocation();
}
