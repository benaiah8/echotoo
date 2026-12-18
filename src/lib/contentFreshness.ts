/**
 * Orders mutable post content by the server's posts.updated_at.
 * The value is the timestamp string the database returned. It is not a device clock.
 * Engagement, membership, and authorization stay on their own contracts.
 */
import { contentGeographicFromRow, mergeContentGeographic } from "./contentGeographic";
import type { PostPatch } from "./postEvents";

const SCALAR_CONTENT_KEYS = [
  "caption",
  "selected_dates",
  "author_id",
  "author",
  "tags",
  "visibility",
  "activities",
  "first_image_url",
  "has_images",
  "image_count",
  "rsvp_capacity",
  "is_recurring",
  "recurrence_days",
  "media_order",
] as const;

type ScalarContentKey = (typeof SCALAR_CONTENT_KEYS)[number];

export type ContentSnapshotOrder =
  | "incoming-newer"
  | "incoming-older"
  | "equal"
  | "incoming-unstamped"
  | "previous-unstamped"
  | "both-unstamped";

function hasOwn(row: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(row, key);
}

/** Server timestamp string, unchanged. Empty and non-strings are omitted. */
export function authoritativeUpdatedAt(row: object | null | undefined): { updated_at?: string } {
  if (!row || !hasOwn(row, "updated_at")) return {};
  const value = (row as Record<string, unknown>).updated_at;
  if (typeof value !== "string") return {};
  const stamp = value.trim();
  return stamp ? { updated_at: stamp } : {};
}

/**
 * Microseconds since Unix epoch. JavaScript Date milliseconds are not used as the
 * stored value, and digits past milliseconds stay in the comparison.
 */
export function contentTimestampMicros(value: string): bigint | null {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?((?:[zZ]|[+-]\d{2}(?::?\d{2})?))$/.exec(
    value.trim()
  );
  if (!match) return null;
  let offset = match[4];
  if (offset === "z" || offset === "Z") offset = "Z";
  else if (/^[+-]\d{2}$/.test(offset)) offset = `${offset}:00`;
  else if (/^[+-]\d{4}$/.test(offset)) offset = `${offset.slice(0, 3)}:${offset.slice(3)}`;
  const ms = Date.parse(`${match[1]}T${match[2]}${offset}`);
  if (!Number.isFinite(ms)) return null;
  const fraction = (match[3] ?? "").padEnd(6, "0").slice(0, 6);
  return BigInt(ms) * 1000n + BigInt(fraction);
}

export function compareContentSnapshots(
  previousUpdatedAt: string | null | undefined,
  incomingUpdatedAt: string | null | undefined
): ContentSnapshotOrder {
  const previous = contentTimestampMicros(previousUpdatedAt ?? "");
  const incoming = contentTimestampMicros(incomingUpdatedAt ?? "");
  if (previous == null && incoming == null) return "both-unstamped";
  if (previous == null) return "previous-unstamped";
  if (incoming == null) return "incoming-unstamped";
  if (incoming > previous) return "incoming-newer";
  if (incoming < previous) return "incoming-older";
  return "equal";
}

function copyKey(target: Record<string, unknown>, source: Record<string, unknown>, key: string): void {
  if (hasOwn(source, key)) target[key] = source[key];
}

function applyGeographic(target: Record<string, unknown>, previous: object, incoming: object): void {
  const group = contentGeographicFromRow(mergeContentGeographic(previous, incoming));
  for (const key of [
    "discovery_place_id",
    "discovery_country_code",
    "discovery_label",
    "discovery_timezone",
  ] as const) {
    if (hasOwn(group, key)) target[key] = group[key];
    else delete target[key];
  }
}

function keepPreviousContent(target: Record<string, unknown>, previous: Record<string, unknown>): void {
  for (const key of SCALAR_CONTENT_KEYS) copyKey(target, previous, key);
  applyGeographic(target, previous, {});
}

function acceptIncomingContent(
  target: Record<string, unknown>,
  previous: Record<string, unknown>,
  incoming: Record<string, unknown>
): void {
  for (const key of SCALAR_CONTENT_KEYS) {
    if (!hasOwn(incoming, key)) copyKey(target, previous, key);
  }
  applyGeographic(target, previous, incoming);
}

function keepEqualContent(
  target: Record<string, unknown>,
  previous: Record<string, unknown>,
  incoming: Record<string, unknown>
): void {
  for (const key of SCALAR_CONTENT_KEYS) {
    if (hasOwn(previous, key)) target[key] = previous[key];
  }
  const previousGroup = contentGeographicFromRow(previous);
  const incomingGroup = contentGeographicFromRow(incoming);
  const previousAssigned = Object.keys(previousGroup).length === 4;
  if (previousAssigned) {
    applyGeographic(target, previous, {});
    return;
  }
  if (Object.keys(incomingGroup).length === 4) {
    applyGeographic(target, {}, incoming);
    return;
  }
  applyGeographic(target, previous, {});
}

/**
 * Merge two representations of the same post.
 * An older incoming snapshot cannot replace newer mutable content.
 * An omitted timestamp is not treated as newer.
 * Equal timestamps keep known content and only fill fields the known row does not have.
 */
export function orderMutablePostContent<T extends Record<string, unknown>>(previous: T, incoming: T): T {
  const previousStamp = authoritativeUpdatedAt(previous).updated_at ?? null;
  const incomingStamp = authoritativeUpdatedAt(incoming).updated_at ?? null;
  const order = compareContentSnapshots(previousStamp, incomingStamp);
  const target = { ...incoming } as Record<string, unknown>;
  const known = previous as Record<string, unknown>;
  const next = incoming as Record<string, unknown>;

  if (order === "incoming-older" || order === "incoming-unstamped") {
    keepPreviousContent(target, known);
    if (previousStamp) target.updated_at = previousStamp;
    else delete target.updated_at;
    return target as T;
  }

  if (order === "equal") {
    keepEqualContent(target, known, next);
    if (previousStamp) target.updated_at = previousStamp;
    return target as T;
  }

  acceptIncomingContent(target, known, next);
  if (incomingStamp) target.updated_at = incomingStamp;
  else if (previousStamp) target.updated_at = previousStamp;
  return target as T;
}

/** Fields a mutation response already returned. Does not invent a timestamp. */
export function serverPostAcknowledgement(post: object | null | undefined): Partial<PostPatch> {
  if (!post) return {};
  const source = post as Record<string, unknown>;
  const stamp = authoritativeUpdatedAt(post).updated_at;
  const geographic = contentGeographicFromRow(post);
  const acknowledgement: Partial<PostPatch> = { ...geographic };
  if (stamp) acknowledgement.updated_at = stamp;
  if (hasOwn(source, "caption") && (typeof source.caption === "string" || source.caption === null)) {
    acknowledgement.caption = source.caption;
  }
  if (hasOwn(source, "selected_dates")) {
    acknowledgement.selected_dates = Array.isArray(source.selected_dates)
      ? source.selected_dates.filter((item): item is string => typeof item === "string")
      : null;
  }
  if (typeof source.author_id === "string") acknowledgement.author_id = source.author_id;
  if (
    hasOwn(source, "media_order") &&
    (Array.isArray(source.media_order) || source.media_order === null)
  ) {
    acknowledgement.media_order = source.media_order;
  }
  return acknowledgement;
}

export type { ScalarContentKey };
