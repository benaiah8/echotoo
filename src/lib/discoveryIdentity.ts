/**
 * Canonical discovery identity. The center stored here is the center sent to
 * PostGIS and the center used in cache keys. Nothing rounds a second time.
 *
 * 0.01 degrees is about 1.1 km. A smaller move stays on the same identity.
 */
export const DISCOVERY_CONTRACT_VERSION = 1;
export const DISCOVERY_CENTER_STEP_DEGREES = 0.01;
export const DISCOVERY_DEFAULT_RADIUS_METERS = 50_000;
export const DISCOVERY_MIN_RADIUS_METERS = 5_000;
export const DISCOVERY_MAX_RADIUS_METERS = 100_000;

export type DiscoveryMode = "legacy" | "ethiopia" | "international" | "unset";

export type DiscoveryCenter = {
  longitude: number;
  latitude: number;
};

export type DiscoveryIdentity = {
  version: typeof DISCOVERY_CONTRACT_VERSION;
  mode: DiscoveryMode;
  countryCode: string | null;
  center: DiscoveryCenter | null;
  radiusMeters: number | null;
  placeId: number | null;
  timeZone: string | null;
};

export const legacyDiscoveryIdentity: DiscoveryIdentity = {
  version: DISCOVERY_CONTRACT_VERSION,
  mode: "legacy",
  countryCode: null,
  center: null,
  radiusMeters: null,
  placeId: null,
  timeZone: "Africa/Addis_Ababa",
};

export function quantizeCoordinate(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error("discovery coordinate is invalid");
  }
  const stepped = Math.round(value / DISCOVERY_CENTER_STEP_DEGREES) * DISCOVERY_CENTER_STEP_DEGREES;
  const normalized = Object.is(stepped, -0) ? 0 : stepped;
  return Number(normalized.toFixed(2));
}

export function quantizeCenter(center: DiscoveryCenter): DiscoveryCenter {
  const latitude = quantizeCoordinate(center.latitude);
  const longitude = quantizeCoordinate(center.longitude);
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new Error("discovery coordinate is invalid");
  }
  return { latitude, longitude };
}

export function normalizeRadiusMeters(radiusMeters: number | null): number | null {
  if (radiusMeters == null) return null;
  if (!Number.isInteger(radiusMeters)) {
    throw new Error("discovery radius is invalid");
  }
  if (
    radiusMeters < DISCOVERY_MIN_RADIUS_METERS ||
    radiusMeters > DISCOVERY_MAX_RADIUS_METERS
  ) {
    throw new Error("discovery radius is invalid");
  }
  return radiusMeters;
}

export function normalizeDiscoveryIdentity(
  identity: DiscoveryIdentity
): DiscoveryIdentity {
  const mode = identity.mode;
  if (mode === "legacy" || mode === "unset") {
    return {
      version: DISCOVERY_CONTRACT_VERSION,
      mode,
      countryCode: null,
      center: null,
      radiusMeters: null,
      placeId: null,
      timeZone: mode === "legacy" ? identity.timeZone ?? "Africa/Addis_Ababa" : null,
    };
  }
  if (!identity.center) {
    throw new Error("discovery center is required");
  }
  const countryCode = identity.countryCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw new Error("discovery country is invalid");
  }
  if (mode === "ethiopia" && countryCode !== "ET") {
    throw new Error("discovery identity is contradictory");
  }
  if (mode === "international" && countryCode === "ET") {
    throw new Error("discovery identity is contradictory");
  }
  return {
    version: DISCOVERY_CONTRACT_VERSION,
    mode,
    countryCode,
    center: quantizeCenter(identity.center),
    radiusMeters: normalizeRadiusMeters(
      identity.radiusMeters ?? DISCOVERY_DEFAULT_RADIUS_METERS
    ),
    placeId: identity.placeId,
    timeZone: identity.timeZone,
  };
}

export function discoveryIdentitiesEqual(
  left: DiscoveryIdentity,
  right: DiscoveryIdentity
): boolean {
  const a = normalizeDiscoveryIdentity(left);
  const b = normalizeDiscoveryIdentity(right);
  return (
    a.mode === b.mode &&
    a.countryCode === b.countryCode &&
    a.radiusMeters === b.radiusMeters &&
    a.placeId === b.placeId &&
    a.timeZone === b.timeZone &&
    a.center?.latitude === b.center?.latitude &&
    a.center?.longitude === b.center?.longitude
  );
}

export function discoveryCacheKey(identity: DiscoveryIdentity): string {
  const normalized = normalizeDiscoveryIdentity(identity);
  const latitude = normalized.center ? normalized.center.latitude.toFixed(2) : "";
  const longitude = normalized.center ? normalized.center.longitude.toFixed(2) : "";
  return [
    normalized.version,
    normalized.mode,
    normalized.countryCode ?? "",
    latitude,
    longitude,
    normalized.radiusMeters ?? "",
    normalized.placeId ?? "",
    normalized.timeZone ?? "",
  ].join("|");
}

/** Arguments that match the normalized center exactly. */
export function discoveryRpcArguments(
  identity: DiscoveryIdentity
): Record<string, string | number | null> {
  const normalized = normalizeDiscoveryIdentity(identity);
  return {
    p_discovery_mode: normalized.mode,
    p_discovery_country_code: normalized.countryCode,
    p_discovery_longitude: normalized.center ? normalized.center.longitude : null,
    p_discovery_latitude: normalized.center ? normalized.center.latitude : null,
    p_discovery_radius_m: normalized.radiusMeters,
  };
}
