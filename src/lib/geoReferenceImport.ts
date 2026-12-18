/**
 * Geographic reference import: parse, validate, and build idempotent SQL.
 * Does not download datasets and does not open a database by itself.
 *
 * The CLI defaults to dry-run. A write requires --execute, and a URL that
 * points at production also requires an explicit project confirmation.
 * Upserts never DELETE. Referenced geo_places rows stay protected by
 * ON DELETE RESTRICT in the foundation migration.
 *
 * Trusted later writes (not implemented here):
 * a verified post copies country, timezone, label, and point from geo_places
 * for discovery_place_id. A preference's place_id must match its country and
 * timezone. The browsing center is not required to equal the city centroid.
 */

export const GEO_IMPORT_LIMITS = {
  maxAlternateNames: 20,
  maxAlternateNameLength: 40,
} as const;

const COUNTRY = /^[A-Z]{2}$/;
const TIMEZONE = /^(?:UTC|[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/;

export type GeoAdmin1Region = {
  countryCode: string;
  admin1Code: string;
  name: string;
  asciiName: string;
};

export type GeoPlaceRow = {
  geonameId: number;
  name: string;
  asciiName: string;
  alternateNames: string[];
  countryCode: string;
  admin1Code: string | null;
  admin1Name: string | null;
  latitude: number;
  longitude: number;
  population: number;
  timezone: string;
};

export type GeoCountryBoundary = {
  isoA2: string;
  name: string;
  wkt: string;
};

export type GeoReferencePlan = {
  regions: GeoAdmin1Region[];
  places: GeoPlaceRow[];
  duplicateCityIds: number[];
};

export class GeoImportRowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeoImportRowError";
  }
}

function requireCountry(value: string, label: string): string {
  const code = value.trim().toUpperCase();
  if (!COUNTRY.test(code)) {
    throw new GeoImportRowError(`${label} must be an ISO alpha-2 code`);
  }
  return code;
}

function requireTimezone(value: string): string {
  const zone = value.trim();
  if (!TIMEZONE.test(zone)) {
    throw new GeoImportRowError(`Invalid IANA timezone: ${zone || "(empty)"}`);
  }
  if (zone !== "UTC") {
    try {
      Intl.DateTimeFormat("en-US", { timeZone: zone });
    } catch {
      throw new GeoImportRowError(`Invalid IANA timezone: ${zone}`);
    }
  }
  return zone;
}

function requireCoordinate(raw: string, min: number, max: number, label: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new GeoImportRowError(`${label} is out of range`);
  }
  return value;
}

/** Cap alternates so a cities500 row cannot store the full alternate-names dump. */
export function limitAlternateNames(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const name = part.trim();
    if (!name || name.length > GEO_IMPORT_LIMITS.maxAlternateNameLength) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= GEO_IMPORT_LIMITS.maxAlternateNames) break;
  }
  return out;
}

/**
 * One GeoNames cities500 record, already split on tabs.
 * Feature class must be P. Feature code is retained only by that check.
 */
export function parseCities500Fields(fields: readonly string[]): GeoPlaceRow {
  if (fields.length < 19) {
    throw new GeoImportRowError("cities500 row has fewer than 19 fields");
  }
  const geonameId = Number(fields[0]);
  if (!Number.isInteger(geonameId) || geonameId <= 0) {
    throw new GeoImportRowError("geoname id must be a positive integer");
  }
  const featureClass = fields[6]?.trim();
  if (featureClass !== "P") {
    throw new GeoImportRowError("cities500 row must be a populated place (class P)");
  }
  const name = fields[1]?.trim() ?? "";
  const asciiName = fields[2]?.trim() ?? "";
  if (!name || !asciiName) {
    throw new GeoImportRowError("city name and ascii name are required");
  }
  const admin1 = fields[10]?.trim() ?? "";
  const population = Number(fields[14] || "0");
  if (!Number.isFinite(population) || population < 0) {
    throw new GeoImportRowError("population must be zero or positive");
  }
  return {
    geonameId,
    name,
    asciiName,
    alternateNames: limitAlternateNames(fields[3] ?? ""),
    countryCode: requireCountry(fields[8] ?? "", "country"),
    admin1Code: admin1 || null,
    admin1Name: null,
    latitude: requireCoordinate(fields[4] ?? "", -90, 90, "latitude"),
    longitude: requireCoordinate(fields[5] ?? "", -180, 180, "longitude"),
    population: Math.trunc(population),
    timezone: requireTimezone(fields[17] ?? ""),
  };
}

/** GeoNames admin1CodesASCII.txt: `CC.ADM\tname\tascii\tgeonameid`. */
export function parseAdmin1Line(line: string): GeoAdmin1Region {
  const [code, name, asciiName] = line.split("\t");
  const parts = (code ?? "").trim().split(".");
  if (parts.length !== 2 || !parts[1]) {
    throw new GeoImportRowError("admin1 code must look like US.NV");
  }
  const countryCode = requireCountry(parts[0] ?? "", "admin1 country");
  const admin1Code = parts[1].trim();
  const display = (name ?? "").trim();
  const ascii = (asciiName ?? "").trim() || display;
  if (!display || !admin1Code) {
    throw new GeoImportRowError("admin1 name is required");
  }
  return { countryCode, admin1Code, name: display, asciiName: ascii };
}

/**
 * Fixture-level check for a Natural Earth polygon. PostGIS still runs
 * ST_MakeValid and ST_IsValid at import. This rejects an empty or
 * non-polygon WKT before that step.
 */
export function parseCountryBoundary(input: GeoCountryBoundary): GeoCountryBoundary {
  const isoA2 = requireCountry(input.isoA2, "boundary country");
  const name = input.name.trim();
  const wkt = input.wkt.trim();
  if (!name) throw new GeoImportRowError("country name is required");
  if (!/^(POLYGON|MULTIPOLYGON)\s*\(/i.test(wkt)) {
    throw new GeoImportRowError("boundary WKT must be POLYGON or MULTIPOLYGON");
  }
  const open = (wkt.match(/\(/g) ?? []).length;
  const close = (wkt.match(/\)/g) ?? []).length;
  if (open === 0 || open !== close) {
    throw new GeoImportRowError("boundary WKT has unbalanced parentheses");
  }
  return { isoA2, name, wkt };
}

/**
 * Upsert plan. A repeated geoname id keeps the later row and is reported.
 * Every city admin1 code gets a region row so the foreign key can be loaded
 * even when the admin1 file has no display name yet.
 */
export function buildGeoReferencePlan(
  cityFieldRows: readonly (readonly string[])[],
  admin1Lines: readonly string[]
): GeoReferencePlan {
  const regions = new Map<string, GeoAdmin1Region>();
  for (const line of admin1Lines) {
    if (!line.trim()) continue;
    const region = parseAdmin1Line(line);
    regions.set(`${region.countryCode}.${region.admin1Code}`, region);
  }

  const places = new Map<number, GeoPlaceRow>();
  const duplicateCityIds: number[] = [];
  for (const fields of cityFieldRows) {
    const place = parseCities500Fields(fields);
    if (places.has(place.geonameId)) duplicateCityIds.push(place.geonameId);
    if (place.admin1Code) {
      const key = `${place.countryCode}.${place.admin1Code}`;
      const known = regions.get(key);
      place.admin1Name = known?.name ?? place.admin1Code;
      if (!known) {
        regions.set(key, {
          countryCode: place.countryCode,
          admin1Code: place.admin1Code,
          name: place.admin1Code,
          asciiName: place.admin1Code,
        });
      }
    }
    places.set(place.geonameId, place);
  }

  return {
    regions: [...regions.values()],
    places: [...places.values()],
    duplicateCityIds,
  };
}

export const GEO_DATASET_ATTRIBUTION = [
  "GeoNames, CC BY 4.0, https://www.geonames.org/",
  "Natural Earth, public domain, https://www.naturalearthdata.com/",
].join(" ");

export const PRODUCTION_PROJECT_REF = "otfbgcvxevwtybfltvuf";

export type GeoImportRejection = {
  source: "cities" | "admin1" | "boundaries";
  line: number;
  message: string;
  featureId?: string;
  featureName?: string;
};

/** Reviewed Natural Earth 5.1.1 features with neither ISO_A2 nor ISO_A2_EH. */
export const REVIEWED_BOUNDARY_SOURCE_REVISION = "geonames-2026-12-05+ne-5.1.1";

export const REVIEWED_BOUNDARY_EXCLUSION_REASON =
  "boundary country must be an ISO alpha-2 code";

export const REVIEWED_BOUNDARY_EXCLUSIONS = [
  { featureId: "ESB", featureName: "Dhekelia" },
  { featureId: "SOL", featureName: "Somaliland" },
  { featureId: "USG", featureName: "USNB Guantanamo Bay" },
  { featureId: "CYN", featureName: "N. Cyprus" },
  { featureId: "CNM", featureName: "Cyprus U.N. Buffer Zone" },
  { featureId: "KAS", featureName: "Siachen Glacier" },
  { featureId: "WSB", featureName: "Akrotiri" },
  { featureId: "SPI", featureName: "Southern Patagonian Ice Field" },
  { featureId: "BRT", featureName: "Bir Tawil" },
  { featureId: "PGA", featureName: "Spratly Is." },
  { featureId: "BJN", featureName: "Bajo Nuevo Bank" },
  { featureId: "SER", featureName: "Serranilla Bank" },
  { featureId: "SCR", featureName: "Scarborough Reef" },
] as const;

/** SHA-256 of the saved official files for the reviewed revision. */
export const REVIEWED_SOURCE_SHA256 = {
  cities: "a42f32786690a07f6736095f55772c8c76a55ffb7c75bf187e475e1048421ea2",
  admin1: "2e4867f5397acb056ea26377601b57af37cb4c81399770225018e9e439e91ad3",
  boundaries: "a94e46c71dfee80566e59211427f9be22d680587de2510e8e578d3fab2a7a2b5",
} as const;

export type DuplicateCityName = {
  name: string;
  countries: string[];
};

export type PreparedGeoImport = {
  sourceRevision: string;
  regions: GeoAdmin1Region[];
  places: GeoPlaceRow[];
  boundaries: GeoCountryBoundary[];
  rejections: GeoImportRejection[];
  duplicateCityIds: number[];
  duplicateNames: DuplicateCityName[];
  duplicateBoundaryIsos: string[];
  countriesMissingBoundary: string[];
  boundariesTopologyDeferred: number;
  estimatedBytes: number;
  attribution: string;
};

type LngLat = [number, number];

function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

function requireRevision(sourceRevision: string): string {
  const revision = sourceRevision.trim();
  if (!revision || revision.length > 80) {
    throw new GeoImportRowError("source revision is required");
  }
  return revision;
}

/** Last row wins. Invalid lines are reported and skipped. */
export function prepareGeoImport(input: {
  citiesText: string;
  admin1Text: string;
  boundariesText: string;
  sourceRevision: string;
}): PreparedGeoImport {
  const sourceRevision = requireRevision(input.sourceRevision);
  const rejections: GeoImportRejection[] = [];
  const adminLines: string[] = [];
  splitLines(input.admin1Text).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      parseAdmin1Line(line);
      adminLines.push(line);
    } catch (error) {
      rejections.push({
        source: "admin1",
        line: index + 1,
        message: error instanceof Error ? error.message : "invalid admin1 row",
      });
    }
  });

  const cityRows: string[][] = [];
  const seenIds = new Set<number>();
  const duplicateCityIds: number[] = [];
  splitLines(input.citiesText).forEach((line, index) => {
    if (!line.trim()) return;
    const fields = line.split("\t");
    try {
      const place = parseCities500Fields(fields);
      if (seenIds.has(place.geonameId)) duplicateCityIds.push(place.geonameId);
      seenIds.add(place.geonameId);
      cityRows.push(fields);
    } catch (error) {
      rejections.push({
        source: "cities",
        line: index + 1,
        message: error instanceof Error ? error.message : "invalid city row",
      });
    }
  });

  const plan = buildGeoReferencePlan(cityRows, adminLines);
  const boundaryStats = { topologyDeferred: 0 };
  const boundaries = parseBoundaryDocument(input.boundariesText, rejections, boundaryStats);
  const names = new Map<string, { label: string; countries: Set<string> }>();
  for (const place of plan.places) {
    const key = place.name.toLowerCase();
    const entry = names.get(key) ?? { label: place.name, countries: new Set<string>() };
    entry.countries.add(place.countryCode);
    names.set(key, entry);
  }
  const duplicateNames: DuplicateCityName[] = [];
  for (const entry of names.values()) {
    if (entry.countries.size > 1) {
      duplicateNames.push({ name: entry.label, countries: [...entry.countries].sort() });
    }
  }
  const duplicateBoundaryIsos: string[] = [];
  const mergedBoundaries: GeoCountryBoundary[] = [];
  const byIso = new Map<string, GeoCountryBoundary[]>();
  for (const boundary of boundaries) {
    const group = byIso.get(boundary.isoA2) ?? [];
    group.push(boundary);
    byIso.set(boundary.isoA2, group);
  }
  for (const [isoA2, group] of byIso) {
    if (group.length === 1) {
      mergedBoundaries.push(group[0]);
      continue;
    }
    duplicateBoundaryIsos.push(isoA2);
    const primary = group.reduce((best, row) =>
      boundaryWeight(row.wkt) > boundaryWeight(best.wkt) ? row : best
    );
    const bodies = group.map((row) => {
      const match = /^MULTIPOLYGON\((.*)\)$/s.exec(row.wkt);
      if (!match?.[1]) throw new GeoImportRowError(`cannot merge boundary ${isoA2}`);
      return match[1];
    });
    mergedBoundaries.push({
      isoA2,
      name: primary.name,
      wkt: `MULTIPOLYGON(${bodies.join(",")})`,
    });
  }
  const bounded = new Set(mergedBoundaries.map((row) => row.isoA2));
  const countriesMissingBoundary = [
    ...new Set(plan.places.map((place) => place.countryCode)),
  ]
    .filter((code) => !bounded.has(code))
    .sort();

  const estimatedBytes =
    plan.places.length * 500 +
    plan.regions.length * 80 +
    boundaries.reduce((sum, row) => sum + row.wkt.length, 0);

  return {
    sourceRevision,
    regions: plan.regions,
    places: plan.places,
    boundaries: mergedBoundaries,
    rejections,
    duplicateCityIds: [...new Set([...duplicateCityIds, ...plan.duplicateCityIds])],
    duplicateNames,
    duplicateBoundaryIsos,
    countriesMissingBoundary,
    boundariesTopologyDeferred: boundaryStats.topologyDeferred,
    estimatedBytes,
    attribution: GEO_DATASET_ATTRIBUTION,
  };
}

function parseBoundaryDocument(
  text: string,
  rejections: GeoImportRejection[],
  stats: { topologyDeferred: number }
): GeoCountryBoundary[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("{")) return parseBoundaryGeoJson(trimmed, rejections, stats);
  const out: GeoCountryBoundary[] = [];
  splitLines(trimmed).forEach((line, index) => {
    if (!line.trim()) return;
    const [iso, name, ...wktParts] = line.split("\t");
    try {
      const assessed = assessBoundaryWkt(wktParts.join("\t"));
      if (assessed.topologyDeferred) stats.topologyDeferred += 1;
      out.push(
        parseCountryBoundary({
          isoA2: iso ?? "",
          name: name ?? "",
          wkt: assessed.wkt,
        })
      );
    } catch (error) {
      rejections.push({
        source: "boundaries",
        line: index + 1,
        message: error instanceof Error ? error.message : "invalid boundary",
      });
    }
  });
  return out;
}

function parseBoundaryGeoJson(
  text: string,
  rejections: GeoImportRejection[],
  stats: { topologyDeferred: number }
): GeoCountryBoundary[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    rejections.push({ source: "boundaries", line: 1, message: "boundary JSON is invalid" });
    return [];
  }
  const features =
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { features?: unknown }).features)
      ? (parsed as { features: unknown[] }).features
      : null;
  if (!features) {
    rejections.push({
      source: "boundaries",
      line: 1,
      message: "boundary JSON must be a FeatureCollection",
    });
    return [];
  }
  const out: GeoCountryBoundary[] = [];
  features.forEach((feature, index) => {
    try {
      out.push(boundaryFromFeature(feature, stats));
    } catch (error) {
      const identity = boundaryFeatureIdentity(feature);
      rejections.push({
        source: "boundaries",
        line: index + 1,
        message: error instanceof Error ? error.message : "invalid feature",
        featureId: identity.featureId,
        featureName: identity.featureName,
      });
    }
  });
  return out;
}

function boundaryFeatureIdentity(feature: unknown): {
  featureId?: string;
  featureName?: string;
} {
  if (!feature || typeof feature !== "object") return {};
  const properties = (feature as { properties?: unknown }).properties;
  if (!properties || typeof properties !== "object") return {};
  const record = properties as Record<string, unknown>;
  const clean = (value: unknown) => String(value ?? "").replace(/\0/g, "").trim();
  const featureId = clean(record.ADM0_A3 ?? record.adm0_a3);
  const featureName = clean(record.NAME ?? record.name);
  return {
    featureId: featureId || undefined,
    featureName: featureName || undefined,
  };
}

function boundaryIso(properties: Record<string, unknown>): string {
  const clean = (value: unknown) => String(value ?? "").replace(/\0/g, "").trim();
  const primary = clean(properties.ISO_A2 ?? properties.iso_a2);
  if (/^[A-Za-z]{2}$/.test(primary)) return primary;
  const english = clean(properties.ISO_A2_EH);
  if (/^[A-Za-z]{2}$/.test(english)) return english;
  return primary;
}

function boundaryFromFeature(
  feature: unknown,
  stats: { topologyDeferred: number }
): GeoCountryBoundary {
  if (!feature || typeof feature !== "object") {
    throw new GeoImportRowError("boundary feature is missing");
  }
  const record = feature as {
    properties?: Record<string, unknown>;
    geometry?: { type?: string; coordinates?: unknown };
  };
  const iso = boundaryIso(record.properties ?? {});
  const name = String(record.properties?.NAME ?? record.properties?.name ?? "");
  const geometry = record.geometry;
  if (!geometry?.type) throw new GeoImportRowError("boundary geometry is missing");
  const assessed = assessBoundaryWkt(geometryToWkt(geometry.type, geometry.coordinates));
  if (assessed.topologyDeferred) stats.topologyDeferred += 1;
  return parseCountryBoundary({
    isoA2: iso,
    name,
    wkt: assessed.wkt,
  });
}

function geometryToWkt(type: string, coordinates: unknown): string {
  if (type === "Polygon") return `POLYGON${ringsToWkt(coordinates)}`;
  if (type === "MultiPolygon") {
    if (!Array.isArray(coordinates)) throw new GeoImportRowError("multipolygon is empty");
    const parts = coordinates.map((polygon) => ringsToWkt(polygon));
    return `MULTIPOLYGON(${parts.join(",")})`;
  }
  throw new GeoImportRowError("boundary geometry must be Polygon or MultiPolygon");
}

function ringsToWkt(coordinates: unknown): string {
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    throw new GeoImportRowError("polygon has no rings");
  }
  const rings = coordinates.map((ring) => {
    if (!Array.isArray(ring)) throw new GeoImportRowError("polygon ring is invalid");
    return ring
      .map((pair) => {
        if (!Array.isArray(pair) || pair.length < 2) {
          throw new GeoImportRowError("polygon position is invalid");
        }
        return `${pair[0]} ${pair[1]}`;
      })
      .join(",");
  });
  return `(${rings.map((ring) => `(${ring})`).join(",")})`;
}

const JS_RING_CROSSING_LIMIT = 80;

/** Structural validity. Large Natural Earth rings are checked with PostGIS ST_IsValid. */
export function assessBoundaryWkt(wkt: string): { wkt: string; topologyDeferred: boolean } {
  const polygons = parseWktPolygons(wkt);
  if (polygons.length === 0) throw new GeoImportRowError("boundary has no polygons");
  let topologyDeferred = false;
  for (const rings of polygons) {
    if (rings.length === 0) throw new GeoImportRowError("polygon has no rings");
    for (const ring of rings) {
      const checkCrossings = ring.length <= JS_RING_CROSSING_LIMIT;
      if (!checkCrossings) topologyDeferred = true;
      validateRing(ring, checkCrossings);
    }
  }
  const body = polygons
    .map(
      (rings) =>
        `(${rings
          .map((ring) => `(${ring.map(([lng, lat]) => `${lng} ${lat}`).join(",")})`)
          .join(",")})`
    )
    .join(",");
  return { wkt: `MULTIPOLYGON(${body})`, topologyDeferred };
}

export function normalizeBoundaryWkt(wkt: string): string {
  return assessBoundaryWkt(wkt).wkt;
}

function boundaryWeight(wkt: string): number {
  return parseWktPolygons(wkt).reduce(
    (sum, rings) => sum + rings.reduce((ringSum, ring) => ringSum + ring.length, 0),
    0
  );
}

function parseWktPolygons(wkt: string): LngLat[][][] {
  const source = wkt.trim();
  const kind = source.match(/^(POLYGON|MULTIPOLYGON)/i);
  if (!kind) throw new GeoImportRowError("boundary WKT must be POLYGON or MULTIPOLYGON");
  let index = kind[0].length;
  const readChar = () => source[index++];
  function parseRing(): LngLat[] {
    if (readChar() !== "(") throw new GeoImportRowError("boundary WKT has unbalanced parentheses");
    const ring: LngLat[] = [];
    let token = "";
    while (index < source.length) {
      const char = readChar();
      if (char === ")") {
        pushPair(ring, token);
        return ring;
      }
      if (char === ",") {
        pushPair(ring, token);
        token = "";
        continue;
      }
      token += char;
    }
    throw new GeoImportRowError("boundary WKT has unbalanced parentheses");
  }
  function parsePolygon(): LngLat[][] {
    if (readChar() !== "(") throw new GeoImportRowError("boundary WKT has unbalanced parentheses");
    const rings: LngLat[][] = [];
    while (index < source.length) {
      while (/\s/.test(source[index] ?? "")) index += 1;
      if (source[index] === ")") {
        index += 1;
        return rings;
      }
      if (source[index] === ",") index += 1;
      rings.push(parseRing());
    }
    throw new GeoImportRowError("boundary WKT has unbalanced parentheses");
  }
  const polygons: LngLat[][][] = [];
  while (/\s/.test(source[index] ?? "")) index += 1;
  if (kind[1].toUpperCase() === "POLYGON") {
    polygons.push(parsePolygon());
  } else if (readChar() !== "(") {
    throw new GeoImportRowError("boundary WKT has unbalanced parentheses");
  } else {
    while (index < source.length) {
      while (/\s/.test(source[index] ?? "")) index += 1;
      if (source[index] === ")") {
        index += 1;
        break;
      }
      if (source[index] === ",") index += 1;
      polygons.push(parsePolygon());
    }
  }
  if (index < source.length && source.slice(index).trim()) {
    throw new GeoImportRowError("boundary WKT has trailing data");
  }
  return polygons;
}

function pushPair(ring: LngLat[], token: string) {
  const parts = token.trim().split(/\s+/);
  if (parts.length < 2 || !parts[0]) return;
  const lng = Number(parts[0]);
  const lat = Number(parts[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new GeoImportRowError("boundary coordinate is out of range");
  }
  ring.push([lng, lat]);
}

function validateRing(ring: LngLat[], checkCrossings: boolean) {
  if (ring.length < 4) throw new GeoImportRowError("polygon ring is too short");
  const [firstLng, firstLat] = ring[0];
  const [lastLng, lastLat] = ring[ring.length - 1];
  if (firstLng !== lastLng || firstLat !== lastLat) {
    throw new GeoImportRowError("polygon ring is not closed");
  }
  if (!checkCrossings) return;
  for (let i = 0; i < ring.length - 1; i += 1) {
    for (let j = i + 1; j < ring.length - 1; j += 1) {
      if (Math.abs(i - j) <= 1) continue;
      if (i === 0 && j === ring.length - 2) continue;
      if (segmentsIntersect(ring[i], ring[i + 1], ring[j], ring[j + 1])) {
        throw new GeoImportRowError("polygon ring crosses itself");
      }
    }
  }
}

function segmentsIntersect(a: LngLat, b: LngLat, c: LngLat, d: LngLat): boolean {
  const orient = (p: LngLat, q: LngLat, r: LngLat) =>
    Math.sign((q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]));
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

export function sqlText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function reviewedSourceIntegrity(input: {
  sourceRevision: string;
  citiesSha256: string;
  admin1Sha256: string;
  boundariesSha256: string;
}): boolean {
  return (
    input.sourceRevision === REVIEWED_BOUNDARY_SOURCE_REVISION &&
    input.citiesSha256 === REVIEWED_SOURCE_SHA256.cities &&
    input.admin1Sha256 === REVIEWED_SOURCE_SHA256.admin1 &&
    input.boundariesSha256 === REVIEWED_SOURCE_SHA256.boundaries
  );
}

/**
 * The 13 reviewed Natural Earth features are exclusions only for one
 * revision, one reason, and the stable ADM0_A3 plus name. Line position
 * is not an identity. Every other rejection stays blocking.
 */
export function classifyGeoImportRejections(prepared: PreparedGeoImport): {
  expectedExclusions: GeoImportRejection[];
  unexpectedRejections: GeoImportRejection[];
} {
  const allowed = new Map<string, string>(
    REVIEWED_BOUNDARY_EXCLUSIONS.map((row) => [row.featureId, row.featureName])
  );
  const revisionMatches = prepared.sourceRevision === REVIEWED_BOUNDARY_SOURCE_REVISION;
  const seen = new Set<string>();
  const expectedExclusions: GeoImportRejection[] = [];
  const unexpectedRejections: GeoImportRejection[] = [];
  for (const row of prepared.rejections) {
    const expectedName = row.featureId ? allowed.get(row.featureId) : undefined;
    const reviewed =
      revisionMatches &&
      row.source === "boundaries" &&
      row.message === REVIEWED_BOUNDARY_EXCLUSION_REASON &&
      expectedName !== undefined &&
      row.featureName === expectedName &&
      !seen.has(row.featureId ?? "");
    if (reviewed && row.featureId) {
      seen.add(row.featureId);
      expectedExclusions.push(row);
    } else {
      unexpectedRejections.push(row);
    }
  }
  return { expectedExclusions, unexpectedRejections };
}

/** Idempotent upserts. Expected exclusions are omitted. Any other rejection blocks SQL. */
export function buildGeoImportSql(prepared: PreparedGeoImport, batchSize = 200): string[] {
  const { unexpectedRejections } = classifyGeoImportRejections(prepared);
  if (unexpectedRejections.length > 0) {
    throw new GeoImportRowError("unexpected rejections block import");
  }
  const size = Math.max(1, Math.trunc(batchSize));
  const statements: string[] = [];
  for (let offset = 0; offset < prepared.regions.length; offset += size) {
    const rows = prepared.regions.slice(offset, offset + size);
    const values = rows
      .map(
        (row) =>
          `(${sqlText(row.countryCode)}, ${sqlText(row.admin1Code)}, ${sqlText(row.name)}, ${sqlText(row.asciiName)}, ${sqlText(prepared.sourceRevision)})`
      )
      .join(",\n");
    statements.push(
      `INSERT INTO public.geo_admin1_regions (country_code, admin1_code, name, ascii_name, source_revision)\nVALUES\n${values}\nON CONFLICT (country_code, admin1_code) DO UPDATE SET name = EXCLUDED.name, ascii_name = EXCLUDED.ascii_name, source_revision = EXCLUDED.source_revision\nWHERE public.geo_admin1_regions.name IS DISTINCT FROM EXCLUDED.name OR public.geo_admin1_regions.ascii_name IS DISTINCT FROM EXCLUDED.ascii_name OR public.geo_admin1_regions.source_revision IS DISTINCT FROM EXCLUDED.source_revision;`
    );
  }
  for (let offset = 0; offset < prepared.places.length; offset += size) {
    const rows = prepared.places.slice(offset, offset + size);
    const values = rows
      .map((row) => {
        const alternates =
          row.alternateNames.length === 0
            ? `ARRAY[]::text[]`
            : `ARRAY[${row.alternateNames.map(sqlText).join(",")}]::text[]`;
        const adminCode = row.admin1Code ? sqlText(row.admin1Code) : "NULL";
        const adminName = row.admin1Name ? sqlText(row.admin1Name) : "NULL";
        return `(${row.geonameId}, ${sqlText(row.name)}, ${sqlText(row.asciiName)}, ${alternates}, ${sqlText(row.countryCode)}, ${adminCode}, ${adminName}, ST_GeogFromText(${sqlText(`SRID=4326;POINT(${row.longitude} ${row.latitude})`)}), ${row.population}, ${sqlText(row.timezone)}, ${sqlText(prepared.sourceRevision)})`;
      })
      .join(",\n");
    statements.push(
      `INSERT INTO public.geo_places (geoname_id, name, ascii_name, alternate_names, country_code, admin1_code, admin1_name, point, population, timezone, source_revision)\nVALUES\n${values}\nON CONFLICT (geoname_id) DO UPDATE SET name = EXCLUDED.name, ascii_name = EXCLUDED.ascii_name, alternate_names = EXCLUDED.alternate_names, country_code = EXCLUDED.country_code, admin1_code = EXCLUDED.admin1_code, admin1_name = EXCLUDED.admin1_name, point = EXCLUDED.point, population = EXCLUDED.population, timezone = EXCLUDED.timezone, source_revision = EXCLUDED.source_revision\nWHERE public.geo_places.name IS DISTINCT FROM EXCLUDED.name OR public.geo_places.ascii_name IS DISTINCT FROM EXCLUDED.ascii_name OR public.geo_places.alternate_names IS DISTINCT FROM EXCLUDED.alternate_names OR public.geo_places.country_code IS DISTINCT FROM EXCLUDED.country_code OR public.geo_places.admin1_code IS DISTINCT FROM EXCLUDED.admin1_code OR public.geo_places.admin1_name IS DISTINCT FROM EXCLUDED.admin1_name OR public.geo_places.point IS DISTINCT FROM EXCLUDED.point OR public.geo_places.population IS DISTINCT FROM EXCLUDED.population OR public.geo_places.timezone IS DISTINCT FROM EXCLUDED.timezone OR public.geo_places.source_revision IS DISTINCT FROM EXCLUDED.source_revision;`
    );
  }
  for (const boundary of prepared.boundaries) {
    statements.push(
      `INSERT INTO public.geo_country_boundaries (iso_a2, name, boundary, source_revision)\nVALUES (${sqlText(boundary.isoA2)}, ${sqlText(boundary.name)}, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText(${sqlText(boundary.wkt)}, 4326)), 3))::geometry(MultiPolygon, 4326), ${sqlText(prepared.sourceRevision)})\nON CONFLICT (iso_a2) DO UPDATE SET name = EXCLUDED.name, boundary = EXCLUDED.boundary, source_revision = EXCLUDED.source_revision\nWHERE public.geo_country_boundaries.name IS DISTINCT FROM EXCLUDED.name OR public.geo_country_boundaries.boundary IS DISTINCT FROM EXCLUDED.boundary OR public.geo_country_boundaries.source_revision IS DISTINCT FROM EXCLUDED.source_revision;`
    );
  }
  statements.push(
    `SELECT 'geo_admin1_regions' AS relation, count(*) AS rows, pg_total_relation_size('public.geo_admin1_regions') AS bytes FROM public.geo_admin1_regions\nUNION ALL SELECT 'geo_places', count(*), pg_total_relation_size('public.geo_places') FROM public.geo_places\nUNION ALL SELECT 'geo_country_boundaries', count(*), pg_total_relation_size('public.geo_country_boundaries') FROM public.geo_country_boundaries;`
  );
  return statements;
}

export function verifiedPostGeographyFromPlace(place: GeoPlaceRow): {
  discoveryPlaceId: number;
  discoveryCountryCode: string;
  latitude: number;
  longitude: number;
  discoveryLabel: string;
  discoveryTimezone: string;
  discoveryPool: "verified";
} {
  return {
    discoveryPlaceId: place.geonameId,
    discoveryCountryCode: place.countryCode,
    latitude: place.latitude,
    longitude: place.longitude,
    discoveryLabel: place.name,
    discoveryTimezone: place.timezone,
    discoveryPool: "verified",
  };
}

export type ImportExecutionRequest = {
  execute: boolean;
  databaseUrl?: string | null;
  confirmProject?: string | null;
  authorizeProductionImport?: boolean;
  authorizeNonlocalImport?: boolean;
  dockerContainer?: string | null;
  allowRejections?: boolean;
};

/** Dry-run unless execute is set. Production URLs need both confirmations. */
export type ImportCliArgs = {
  cities?: string;
  admin1?: string;
  boundaries?: string;
  sourceRevision?: string;
  execute: boolean;
  confirmProject?: string;
  authorizeProductionImport: boolean;
  batchSize: number;
  databaseUrl?: string;
  dockerContainer?: string;
  authorizeNonlocalImport: boolean;
  reportOut?: string;
  allowRejections: boolean;
};

export function parseImportArgs(argv: readonly string[]): ImportCliArgs {
  const args: ImportCliArgs = {
    execute: false,
    authorizeProductionImport: false,
    authorizeNonlocalImport: false,
    allowRejections: false,
    batchSize: 200,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--execute") {
      args.execute = true;
    } else if (flag === "--authorize-production-import") {
      args.authorizeProductionImport = true;
    } else if (flag === "--authorize-nonlocal-import") {
      args.authorizeNonlocalImport = true;
    } else if (flag === "--allow-rejections") {
      args.allowRejections = true;
    } else if (flag === "--cities" && next) {
      args.cities = next;
      i += 1;
    } else if (flag === "--admin1" && next) {
      args.admin1 = next;
      i += 1;
    } else if (flag === "--boundaries" && next) {
      args.boundaries = next;
      i += 1;
    } else if (flag === "--source-revision" && next) {
      args.sourceRevision = next;
      i += 1;
    } else if (flag === "--confirm-project" && next) {
      args.confirmProject = next;
      i += 1;
    } else if (flag === "--batch-size" && next) {
      args.batchSize = Number(next);
      i += 1;
    } else if (flag === "--database-url" && next) {
      args.databaseUrl = next;
      i += 1;
    } else if (flag === "--docker-container" && next) {
      args.dockerContainer = next;
      i += 1;
    } else if (flag === "--report-out" && next) {
      args.reportOut = next;
      i += 1;
    } else {
      throw new GeoImportRowError(`Unknown import argument: ${flag}`);
    }
  }
  return args;
}

export function summarizeGeoImport(prepared: PreparedGeoImport, statements: string[] | null) {
  const { expectedExclusions, unexpectedRejections } = classifyGeoImportRejections(prepared);
  const unexpectedCounts: Record<string, number> = {};
  for (const row of unexpectedRejections) {
    const key = `${row.source}: ${row.message}`;
    unexpectedCounts[key] = (unexpectedCounts[key] ?? 0) + 1;
  }
  return {
    mode: unexpectedRejections.length === 0 && statements ? "sql-ready" : "blocked",
    sourceRevision: prepared.sourceRevision,
    regions: prepared.regions.length,
    places: prepared.places.length,
    boundaries: prepared.boundaries.length,
    expectedExclusionCount: expectedExclusions.length,
    unexpectedRejectionCount: unexpectedRejections.length,
    expectedExclusions: expectedExclusions.map((row) => ({
      featureId: row.featureId ?? null,
      featureName: row.featureName ?? null,
      source: row.source,
      message: row.message,
      line: row.line,
    })),
    unexpectedRejections: unexpectedRejections.map((row) => ({
      featureId: row.featureId ?? null,
      featureName: row.featureName ?? null,
      source: row.source,
      message: row.message,
      line: row.line,
    })),
    unexpectedRejectionCounts: unexpectedCounts,
    duplicateCityIdCount: prepared.duplicateCityIds.length,
    duplicateNameCount: prepared.duplicateNames.length,
    duplicateBoundaryIsos: prepared.duplicateBoundaryIsos,
    countriesMissingBoundary: prepared.countriesMissingBoundary,
    boundariesTopologyDeferred: prepared.boundariesTopologyDeferred,
    estimatedBytes: prepared.estimatedBytes,
    sqlStatements: statements?.length ?? 0,
    attribution: prepared.attribution,
    writes: false,
  };
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export const PRODUCTION_DIRECT_HOST = `db.${PRODUCTION_PROJECT_REF}.supabase.co`;

/** Confirmed Supabase session pooler. The host is shared, so the username identifies the project. */
export const PRODUCTION_SESSION_POOLER_HOST = "aws-1-eu-central-1.pooler.supabase.com";

export const PRODUCTION_POOLER_USER = `postgres.${PRODUCTION_PROJECT_REF}`;

/** PEM file hash of scripts/certs/supabase-prod-ca-2021.crt, the Supabase Root 2021 CA. */
export const SUPABASE_ROOT_CA_SHA256 =
  "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7";

export type ProductionDatabaseTarget = {
  mode: "direct" | "session-pooler";
  host: string;
  port: number;
  user: string;
  database: string;
  sslmode: string;
};

/**
 * Production connections use sslmode=verify-full with the pinned Supabase Root 2021 CA.
 * That checks the certificate chain and the server hostname.
 * require encrypts without identifying the server, so it is not accepted.
 */
function assertEncryptedSslMode(sslmode: string): void {
  if (sslmode !== "verify-full") {
    throw new GeoImportRowError(
      "production database connections require sslmode=verify-full"
    );
  }
}

function parseDatabaseUrl(databaseUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new GeoImportRowError("database URL is invalid");
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new GeoImportRowError("database URL must use the postgresql scheme");
  }
  return parsed;
}

function databasePort(parsed: URL): number {
  if (!parsed.port) return 5432;
  const port = Number(parsed.port);
  if (!Number.isInteger(port)) throw new GeoImportRowError("database port is invalid");
  return port;
}

function databaseName(parsed: URL): string {
  return decodeURIComponent(parsed.pathname.replace(/^\//, ""));
}

/**
 * Password from the raw URI, decoded the same way as the PowerShell session.
 * Node's URL.password keeps percent-encoding for the postgresql scheme, so a
 * password containing @ or / would be sent literally as %40 or %2F.
 */
export function databasePassword(databaseUrl: string): string {
  const scheme = databaseUrl.indexOf("://");
  if (scheme < 0) throw new GeoImportRowError("database URL is invalid");
  const rest = databaseUrl.slice(scheme + 3);
  const at = rest.lastIndexOf("@");
  if (at <= 0) throw new GeoImportRowError("database password is required");
  const userInfo = rest.slice(0, at);
  const colon = userInfo.indexOf(":");
  if (colon < 0 || colon >= userInfo.length - 1) {
    throw new GeoImportRowError("database password is required");
  }
  try {
    return decodeURIComponent(userInfo.slice(colon + 1));
  } catch {
    throw new GeoImportRowError("database password encoding is invalid");
  }
}

/** Environment psql reads inside the PostGIS image. The password stays here, never on argv. */
export function productionPsqlEnvironment(connection: {
  host: string;
  port: number;
  user: string;
  database: string;
  password: string;
  sslmode: string;
}): Record<string, string> {
  return {
    PGHOST: connection.host,
    PGPORT: String(connection.port),
    PGUSER: connection.user,
    PGDATABASE: connection.database,
    PGPASSWORD: connection.password,
    PGSSLMODE: connection.sslmode,
    PGSSLROOTCERT: "/supabase-ca.crt",
    PGCONNECT_TIMEOUT: "10",
  };
}

/**
 * Replace any inherited PGUSER or PGPASSWORD.
 * Windows environment names are case-insensitive, so a stale pguser=postgres
 * must be removed before the pooler username is set.
 */
export function withProductionPsqlEnvironment(
  base: NodeJS.ProcessEnv,
  connection: {
    host: string;
    port: number;
    user: string;
    database: string;
    password: string;
    sslmode: string;
  }
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === "pguser" || key.toLowerCase() === "pgpassword") {
      delete env[key];
    }
  }
  return { ...env, ...productionPsqlEnvironment(connection) };
}

/** psql arguments for the PostGIS image. -U is the pooler username, not the image user. */
export function productionImagePsqlArgs(user: string): string[] {
  return ["-U", user, "-v", "ON_ERROR_STOP=1", "-f", "/import.sql"];
}

export function isSupabaseDatabaseHost(host: string): boolean {
  return (
    host === PRODUCTION_DIRECT_HOST ||
    host === PRODUCTION_SESSION_POOLER_HOST ||
    host.endsWith(".supabase.co") ||
    host.endsWith(".supabase.com") ||
    host.endsWith(".pooler.supabase.com")
  );
}

/** Hide the userinfo password. The result is safe to log. */
export function redactDatabaseUrl(databaseUrl: string): string {
  return databaseUrl.replace(/(\/\/[^:/@]*:)([^@/]+)(@)/, "$1***$3");
}

/**
 * Accept only the direct project host or the confirmed session pooler.
 * The pooler hostname is shared, so the project-specific username is required.
 */
export function describeProductionDatabaseUrl(databaseUrl: string): ProductionDatabaseTarget {
  const parsed = parseDatabaseUrl(databaseUrl);
  const host = parsed.hostname.toLowerCase();
  if (!parsed.port) {
    throw new GeoImportRowError("database port must be explicit");
  }
  const port = databasePort(parsed);
  const database = databaseName(parsed);
  const user = decodeURIComponent(parsed.username);
  const sslmode = (parsed.searchParams.get("sslmode") ?? "").toLowerCase();
  if (port === 6543) {
    throw new GeoImportRowError("transaction pooler port 6543 is not allowed");
  }
  if (host.endsWith(".pooler.supabase.com")) {
    if (host !== PRODUCTION_SESSION_POOLER_HOST) {
      throw new GeoImportRowError("unexpected session pooler host");
    }
    if (port !== 5432) {
      throw new GeoImportRowError("session pooler port must be 5432");
    }
    if (database !== "postgres") {
      throw new GeoImportRowError("session pooler database must be postgres");
    }
    if (user !== PRODUCTION_POOLER_USER) {
      throw new GeoImportRowError(
        "session pooler username must be postgres.otfbgcvxevwtybfltvuf"
      );
    }
    assertEncryptedSslMode(sslmode);
    return { mode: "session-pooler", host, port, user, database, sslmode };
  }
  if (host.endsWith(".supabase.co") || host.endsWith(".supabase.com")) {
    if (host !== PRODUCTION_DIRECT_HOST) {
      throw new GeoImportRowError("unexpected database host");
    }
    if (port !== 5432) {
      throw new GeoImportRowError("direct connection port must be 5432");
    }
    if (database !== "postgres") {
      throw new GeoImportRowError("direct connection database must be postgres");
    }
    if (user !== "postgres") {
      throw new GeoImportRowError("direct connection username must be postgres");
    }
    assertEncryptedSslMode(sslmode);
    return { mode: "direct", host, port, user, database, sslmode };
  }
  throw new GeoImportRowError("unexpected database host");
}

/** A write target is local only when the URL host is loopback. */
export function isLoopbackDatabaseUrl(databaseUrl: string): boolean {
  let host = "";
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    return false;
  }
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

function isHostedSupabaseUrl(databaseUrl: string): boolean {
  try {
    return isSupabaseDatabaseHost(new URL(databaseUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Dry-run unless execute is set.
 * Loopback URLs and an explicit local Docker container may write.
 * Every other target, including an unknown Supabase project, needs
 * --authorize-nonlocal-import. A hosted Supabase URL also needs the
 * production confirmation flags.
 */
export function assertImportMayWrite(request: ImportExecutionRequest): void {
  if (request.allowRejections) {
    throw new GeoImportRowError(
      "blanket --allow-rejections cannot bypass rejection safety"
    );
  }
  if (!request.execute) {
    throw new GeoImportRowError("dry-run does not write");
  }
  const url = request.databaseUrl?.trim() ?? "";
  const container = request.dockerContainer?.trim() ?? "";
  if (!url && !container) {
    throw new GeoImportRowError("DATABASE_URL or --docker-container is required to write");
  }
  if (url && container) {
    throw new GeoImportRowError("pass either DATABASE_URL or --docker-container");
  }
  if (container) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,120}$/.test(container)) {
      throw new GeoImportRowError("docker container name is invalid");
    }
    if (container.includes(PRODUCTION_PROJECT_REF)) {
      throw new GeoImportRowError("refusing a container name that contains the production project");
    }
    return;
  }
  let parsedPort = "";
  try {
    parsedPort = new URL(url).port;
  } catch {
    throw new GeoImportRowError("database URL is invalid");
  }
  if (parsedPort === "6543") {
    throw new GeoImportRowError("transaction pooler port 6543 is not allowed");
  }
  const hosted = isHostedSupabaseUrl(url);
  if (hosted) {
    describeProductionDatabaseUrl(url);
    if (request.confirmProject?.trim() !== PRODUCTION_PROJECT_REF) {
      throw new GeoImportRowError(
        "hosted import requires --confirm-project otfbgcvxevwtybfltvuf"
      );
    }
    if (request.authorizeProductionImport !== true) {
      throw new GeoImportRowError("hosted import requires --authorize-production-import");
    }
    return;
  }
  if (!isLoopbackDatabaseUrl(url) && request.authorizeNonlocalImport !== true) {
    throw new GeoImportRowError("non-local import requires --authorize-nonlocal-import");
  }
}

/** Production writes stay on the reviewed revision and the pinned file hashes. */
export function assertProductionImportSources(input: {
  execute: boolean;
  databaseUrl?: string | null;
  authorizeProductionImport?: boolean;
  sourceRevision: string;
  citiesSha256: string;
  admin1Sha256: string;
  boundariesSha256: string;
}): void {
  if (!input.execute) return;
  const url = input.databaseUrl?.trim() ?? "";
  const production = input.authorizeProductionImport === true || isHostedSupabaseUrl(url);
  if (!production) return;
  if (!reviewedSourceIntegrity(input)) {
    throw new GeoImportRowError(
      "production import requires the reviewed source revision and matching file hashes"
    );
  }
}
