/**
 * Geographic fields already stored on a post. Public responses carry these
 * four values and never a coordinate or a discovery pool.
 * A key that is absent is an incomplete response. Null is an authoritative
 * assignment of "no city".
 */

export const CONTENT_GEOGRAPHIC_KEYS = [
  "discovery_place_id",
  "discovery_country_code",
  "discovery_label",
  "discovery_timezone",
] as const;

export type ContentGeographicKey = (typeof CONTENT_GEOGRAPHIC_KEYS)[number];

export type ContentGeographicFields = {
  discovery_place_id?: number | null;
  discovery_country_code?: string | null;
  discovery_label?: string | null;
  discovery_timezone?: string | null;
};

function hasOwn(row: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(row, key);
}

function placeId(value: unknown): number | null | undefined {
  if (value == null) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Copy only keys the response actually included. */
export function contentGeographicFromRow(row: object | null | undefined): ContentGeographicFields {
  if (!row) return {};
  const source = row as Record<string, unknown>;
  const fields: ContentGeographicFields = {};
  if (hasOwn(source, "discovery_place_id")) {
    fields.discovery_place_id = placeId(source.discovery_place_id);
  }
  if (hasOwn(source, "discovery_country_code")) {
    fields.discovery_country_code = text(source.discovery_country_code);
  }
  if (hasOwn(source, "discovery_label")) {
    fields.discovery_label = text(source.discovery_label);
  }
  if (hasOwn(source, "discovery_timezone")) {
    fields.discovery_timezone = text(source.discovery_timezone);
  }
  return fields;
}

function presentedKeys(row: object): ContentGeographicKey[] {
  const source = row as Record<string, unknown>;
  return CONTENT_GEOGRAPHIC_KEYS.filter((key) => hasOwn(source, key));
}

/**
 * The four fields are one assignment. A response that includes every field
 * replaces the assignment, including an authoritative clear. A response that
 * omits the group keeps the previous assignment. A response that includes
 * only some fields is incomplete and does not mix with the previous city.
 */
export function mergeContentGeographic<T extends object>(previous: T | null | undefined, next: T): T {
  const incomingComplete = presentedKeys(next).length === CONTENT_GEOGRAPHIC_KEYS.length;
  const previousComplete = previous != null && presentedKeys(previous).length === CONTENT_GEOGRAPHIC_KEYS.length;
  const record = { ...(previous ?? {}), ...next } as Record<string, unknown>;
  for (const key of CONTENT_GEOGRAPHIC_KEYS) delete record[key];
  const assignment = incomingComplete
    ? contentGeographicFromRow(next)
    : previousComplete
      ? contentGeographicFromRow(previous as object)
      : {};
  return { ...record, ...assignment } as T;
}

/** People event rows. Absent keys stay off the object. */
export function sourceLocationFromRow(row: object): {
  source_label?: string | null;
  source_country_code?: string | null;
} {
  const source = row as Record<string, unknown>;
  const hasLabel = hasOwn(source, "source_label");
  const hasCountry = hasOwn(source, "source_country_code");
  if (!hasLabel || !hasCountry) return {};
  return {
    source_label: text(source.source_label),
    source_country_code: text(source.source_country_code),
  };
}
