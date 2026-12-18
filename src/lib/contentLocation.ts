/**
 * Content place for one post. Distinct from the browsing discovery identity.
 * The server copies country, point, label, timezone, and pool from geo_places.
 * Publishing RPCs run only in the private development opt-in. Every other
 * build leaves the post payload unchanged.
 */
import { developmentGeographicWriteBlocked, GEOGRAPHIC_PRIVATE_CLIENT_ENABLED } from "./featureFlags";
import { assertDisposableLabReady, geographicLabOptIn } from "./geographicLabGuard";
import {
  canonicalDiscoveryCityTitle,
  type DiscoveryCityChoice,
} from "./discoveryLocationSelector";
import { getDiscoveryLocationState, type DiscoveryLocationState } from "./discoveryLocation";
import { persistDraftContentPlace, readDraftContentPlace } from "./drafts";
import {
  persistCanonicalEditPostData,
  readCanonicalEditPostData,
} from "./editPostBootstrap";
import { wallTimeToUtc, type WallClock } from "./timeZones";
import {
  CONTENT_GEOGRAPHIC_KEYS,
  contentGeographicFromRow,
  type ContentGeographicFields,
} from "./contentGeographic";

export const GEOGRAPHIC_PUBLISHING_RPC_ENABLED = GEOGRAPHIC_PRIVATE_CLIENT_ENABLED;
export const CONTENT_LOCATION_UI_ENABLED = GEOGRAPHIC_PRIVATE_CLIENT_ENABLED;

export type ContentPlaceSelection = {
  geonameId: number;
  name: string;
  admin1Name: string | null;
  countryCode: string;
  countryName: string | null;
  timeZone: string;
};

export type ContentPlaceClock = {
  placeId: number;
  timeZone: string;
};

export type ContentLocationDefault = {
  place: ContentPlaceSelection | null;
  source: "explicit" | "managed" | "device" | "required";
};

let pendingPlace: ContentPlaceSelection | null = null;

export function contentLocationUiVisible(): boolean {
  return CONTENT_LOCATION_UI_ENABLED;
}

export function contentPlaceFromCity(city: DiscoveryCityChoice): ContentPlaceSelection {
  return {
    geonameId: city.geonameId,
    name: city.name,
    admin1Name: city.admin1Name,
    countryCode: city.countryCode,
    countryName: city.countryName,
    timeZone: city.timeZone,
  };
}

/** The place timezone is stored for a later scheduling group. Dates are not rewritten here. */
export function contentPlaceClock(place: ContentPlaceSelection): ContentPlaceClock {
  return { placeId: place.geonameId, timeZone: place.timeZone };
}

export function browsingPlaceSuggestion(
  state: DiscoveryLocationState
): ContentPlaceSelection | null {
  if (state.basis !== "chosen") return null;
  const identity = state.identity;
  if (
    identity.placeId == null ||
    identity.countryCode == null ||
    identity.timeZone == null ||
    identity.mode === "legacy" ||
    identity.mode === "unset"
  ) {
    return null;
  }
  const name = canonicalDiscoveryCityTitle(state.label, "");
  if (!name) return null;
  return {
    geonameId: identity.placeId,
    name,
    admin1Name: null,
    countryCode: identity.countryCode,
    countryName: null,
    timeZone: identity.timeZone,
  };
}

/**
 * A confirmed device city is an automatic fix that resolved a place.
 * A city chosen only to browse does not publish a normal post.
 */
export function devicePlaceSuggestion(
  state: DiscoveryLocationState
): ContentPlaceSelection | null {
  if (state.source !== "automatic" || state.basis !== "chosen") return null;
  return browsingPlaceSuggestion(state);
}

/**
 * Explicit place, then a managed account's publishing city, then a confirmed
 * device city for a normal post. Events wait for the author's city. Browsing
 * a city never becomes the content place. An assigned flow ignores the
 * operator's device.
 */
export function resolveContentLocationDefault(input: {
  explicit: ContentPlaceSelection | null;
  managed: ContentPlaceSelection | null;
  device: ContentPlaceSelection | null;
  browsing: ContentPlaceSelection | null;
  assigned: boolean;
  kind: "post" | "event";
}): ContentLocationDefault {
  if (input.explicit) return { place: input.explicit, source: "explicit" };
  if (input.assigned) {
    if (input.managed) return { place: input.managed, source: "managed" };
    return { place: null, source: "required" };
  }
  if (input.kind === "post" && input.device) {
    return { place: input.device, source: "device" };
  }
  return { place: null, source: "required" };
}

/** An explicit city that is not the confirmed device city. */
export function explicitRemoteContentCity(input: {
  source: ComposerPlaceSource;
  placeId: number | null;
  devicePlaceId: number | null;
}): boolean {
  return (
    input.source === "explicit" &&
    input.placeId != null &&
    input.placeId !== input.devicePlaceId
  );
}

/** Canvas pill: a remote explicit city, and every confirmed event city. */
export function contentCanvasCityVisible(input: {
  kind: "post" | "event";
  source: ComposerPlaceSource;
  placeId: number | null;
  devicePlaceId: number | null;
}): boolean {
  if (input.placeId == null) return false;
  if (input.kind === "event") return true;
  return explicitRemoteContentCity(input);
}

/**
 * A new normal post in a remote city, with no date, asks once before publishing.
 * Events, edits, and local posts do not.
 */
export function remotePostNeedsDateConfirmation(input: {
  editing: boolean;
  kind: "post" | "event";
  source: ComposerPlaceSource;
  placeId: number | null;
  devicePlaceId: number | null;
  hasSchedule: boolean;
}): boolean {
  if (input.editing || input.kind !== "post" || input.hasSchedule) return false;
  return explicitRemoteContentCity(input);
}

/** An event without a date opens the date selector. A dated event keeps that schedule. */
export function cityPickFollowUp(input: {
  kind: "post" | "event";
  hasSchedule: boolean;
}): "date" | "none" {
  if (input.kind === "event" && !input.hasSchedule) return "date";
  return "none";
}

export function editedAssignmentNeedsPlaceWrite(input: {
  placeId: number | null;
  dates: string[];
  originalPlaceId: number | null;
  originalDates: string[] | null;
}): boolean {
  if (input.placeId == null) return false;
  if (input.originalPlaceId == null || input.originalDates == null) return true;
  if (input.placeId !== input.originalPlaceId) return true;
  if (input.originalDates.length !== input.dates.length) return true;
  return input.dates.some((iso, index) => {
    const next = new Date(iso).getTime();
    const saved = new Date(input.originalDates?.[index] ?? "").getTime();
    return !Number.isFinite(next) || next !== saved;
  });
}

/** Edit save: the place RPC owns a changed city or schedule. An unchanged one is left alone. */
export function planEditedGeographicSave(selectedDatesIso: string[]): {
  omitSchedule: boolean;
  attachPlace: boolean;
} {
  const place = getPendingContentPlace();
  if (!geographicPublishWritesEnabled() || !place) {
    return { omitSchedule: false, attachPlace: false };
  }
  const saved = readCanonicalEditPostData();
  return {
    omitSchedule: true,
    attachPlace: editedAssignmentNeedsPlaceWrite({
      placeId: place.geonameId,
      dates: selectedDatesIso,
      originalPlaceId: saved?.originalContentPlace?.geonameId ?? null,
      originalDates: saved?.originalSelectedDates ?? null,
    }),
  };
}

export function setPendingContentPlace(place: ContentPlaceSelection | null): void {
  pendingPlace = place;
}

export function getPendingContentPlace(): ContentPlaceSelection | null {
  return pendingPlace;
}

export function resetPendingContentPlaceForTests(): void {
  pendingPlace = null;
  composerView = { place: null, source: "required" };
  composerListeners.clear();
}

export type ComposerPlaceSource = "explicit" | "device" | "required" | "kept";

export type ComposerPlaceView = {
  place: ContentPlaceSelection | null;
  source: ComposerPlaceSource;
};

let composerView: ComposerPlaceView = { place: null, source: "required" };
const composerListeners = new Set<() => void>();

function emitComposerPlace(): void {
  for (const listener of composerListeners) listener();
}

export function subscribeComposerPlace(listener: () => void): () => void {
  composerListeners.add(listener);
  return () => composerListeners.delete(listener);
}

export function getComposerPlaceView(): ComposerPlaceView {
  return composerView;
}

/** Explicit city, then a confirmed device city for a normal post. Editing keeps the saved post. */
export function syncComposerPlace(input: {
  kind: "post" | "event";
  explicit: ContentPlaceSelection | null;
  device: ContentPlaceSelection | null;
  keepSaved: boolean;
}): ComposerPlaceView {
  if (input.keepSaved && !input.explicit) {
    composerView = { place: null, source: "kept" };
    pendingPlace = null;
    emitComposerPlace();
    return composerView;
  }
  const resolved = resolveContentLocationDefault({
    explicit: input.explicit,
    managed: null,
    device: input.device,
    browsing: null,
    assigned: false,
    kind: input.kind,
  });
  composerView = {
    place: resolved.place,
    source:
      resolved.source === "explicit"
        ? "explicit"
        : resolved.source === "device"
          ? "device"
          : "required",
  };
  pendingPlace = resolved.place;
  emitComposerPlace();
  return composerView;
}

/** Restore an explicit draft or edited city. A browsing city is not consulted. */
export function hydrateComposerPlace(
  kind: "post" | "event",
  editing: boolean
): ComposerPlaceView {
  const stored = editing
    ? readCanonicalEditPostData()?.contentPlace ?? null
    : readDraftContentPlace() ?? null;
  return syncComposerPlace({
    kind,
    explicit: stored,
    device: devicePlaceSuggestion(getDiscoveryLocationState()),
    keepSaved: editing && !stored,
  });
}

/** Author chose a city. Discovery location is left unchanged. */
export function chooseComposerCity(
  place: ContentPlaceSelection,
  kind: "post" | "event",
  editing: boolean
): ComposerPlaceView {
  if (editing) {
    const current = readCanonicalEditPostData();
    if (current) persistCanonicalEditPostData({ ...current, contentPlace: place });
  } else {
    persistDraftContentPlace(place);
  }
  return syncComposerPlace({
    kind,
    explicit: place,
    device: null,
    keepSaved: false,
  });
}

export type ContentPlaceAttachResult =
  | { sent: false; reason: "disabled" | "empty" }
  | { sent: true; assignment: ContentGeographicFields | null };

/** Production builds skip the network call. The post payload is unchanged. */
export async function attachContentPlaceIfEnabled(
  postId: string,
  selectedDatesIso: string[] = []
): Promise<ContentPlaceAttachResult> {
  if (!GEOGRAPHIC_PUBLISHING_RPC_ENABLED) return { sent: false, reason: "disabled" };
  if (developmentGeographicWriteBlocked()) return { sent: false, reason: "disabled" };
  if (geographicLabOptIn()) await assertDisposableLabReady();
  const place = pendingPlace;
  if (!place || !postId) return { sent: false, reason: "empty" };
  const walls = selectedDatesIso.filter(Boolean).map((iso) => {
    const instant = new Date(iso);
    return {
      year: instant.getFullYear(),
      month: instant.getMonth() + 1,
      day: instant.getDate(),
      hours: instant.getHours(),
      minutes: instant.getMinutes(),
    };
  });
  const clientInstants = walls.map((wall) =>
    wallTimeToUtc(wall, place.timeZone).utc.toISOString()
  );
  const { supabase } = await import("./supabaseClient");
  const { data, error } = await supabase.rpc("set_post_discovery_place", {
    p_post_id: postId,
    p_place_id: place.geonameId,
    ...(walls.length
      ? { p_wall_clock: walls, p_client_instants: clientInstants }
      : {}),
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as object | null | undefined;
  const assignment = contentGeographicFromRow(row);
  return {
    sent: true,
    assignment:
      Object.keys(assignment).length === CONTENT_GEOGRAPHIC_KEYS.length
        ? assignment
        : null,
  };
}

/** Geographic place writes. Off while release persistence is held, including a standard production build. */
export function geographicPublishWritesEnabled(): boolean {
  return GEOGRAPHIC_PUBLISHING_RPC_ENABLED && !developmentGeographicWriteBlocked();
}

export const GEOGRAPHIC_ASSIGNMENT_UNSAVED_MESSAGE =
  "This city can't be saved yet, so the post was not published.";

export function geographicAssignmentDroppedFor(input: {
  clientEnabled: boolean;
  writesEnabled: boolean;
  hasPlace: boolean;
}): boolean {
  return input.clientEnabled && !input.writesEnabled && input.hasPlace;
}

/** An assigned city would be dropped by the ordinary publish path. */
export function geographicAssignmentDroppedOnOrdinaryPublish(): boolean {
  return geographicAssignmentDroppedFor({
    clientEnabled: GEOGRAPHIC_PUBLISHING_RPC_ENABLED,
    writesEnabled: geographicPublishWritesEnabled(),
    hasPlace: getPendingContentPlace() != null,
  });
}

/** An edit that changes the city or its schedule cannot be saved without the place write. */
export function geographicEditWouldDropAssignment(selectedDatesIso: string[]): boolean {
  if (!geographicAssignmentDroppedOnOrdinaryPublish()) return false;
  const place = getPendingContentPlace();
  if (!place) return false;
  const saved = readCanonicalEditPostData();
  return editedAssignmentNeedsPlaceWrite({
    placeId: place.geonameId,
    dates: selectedDatesIso,
    originalPlaceId: saved?.originalContentPlace?.geonameId ?? null,
    originalDates: saved?.originalSelectedDates ?? null,
  });
}

/**
 * The development server must not publish a new post through the ordinary
 * path while city writes are held. A standard production build still uses
 * that ordinary path until release persistence is turned on.
 */
export function geographicDevPublishBlockedFor(env: {
  clientEnabled: boolean;
  writesBlocked: boolean;
  dev: boolean;
  mode: string;
}): boolean {
  return (
    env.clientEnabled &&
    env.writesBlocked &&
    env.dev === true &&
    env.mode === "development"
  );
}

export function geographicDevPublishBlocked(): boolean {
  return geographicDevPublishBlockedFor({
    clientEnabled: GEOGRAPHIC_PUBLISHING_RPC_ENABLED,
    writesBlocked: developmentGeographicWriteBlocked(),
    dev: import.meta.env.DEV === true,
    mode: import.meta.env.MODE,
  });
}

function wallClockFromIso(selectedDatesIso: string[]): WallClock[] {
  return selectedDatesIso.filter(Boolean).map((iso) => {
    const instant = new Date(iso);
    return {
      year: instant.getFullYear(),
      month: instant.getMonth() + 1,
      day: instant.getDate(),
      hours: instant.getHours(),
      minutes: instant.getMinutes(),
    };
  });
}

export type PreparedPublishResult = {
  post: Record<string, unknown>;
  created: boolean;
};

/**
 * Saves a draft, asks the server to copy the city, then publishes that draft.
 * A failed city or publish call leaves the draft and does not create a second post.
 */
export async function publishPreparedContent(input: {
  postId: string;
  payload: Record<string, unknown>;
  place: ContentPlaceSelection;
  selectedDatesIso: string[];
}): Promise<PreparedPublishResult> {
  if (!geographicPublishWritesEnabled()) {
    throw new Error(
      "Publishing isn't available right now, so nothing was posted."
    );
  }
  if (geographicLabOptIn()) await assertDisposableLabReady();
  const { supabase } = await import("./supabaseClient");
  const draftPayload = { ...input.payload };
  delete draftPayload.selected_dates;
  const prepared = await supabase.rpc("owner_prepare_content_draft", {
    p_post_id: input.postId,
    p_payload: draftPayload,
  });
  if (prepared.error) {
    throw new Error(prepared.error.message || "Could not save the draft");
  }
  const preparedRow = (Array.isArray(prepared.data) ? prepared.data[0] : prepared.data) as {
    post?: Record<string, unknown> | null;
  } | null;
  const existing = preparedRow?.post;
  if (!existing || typeof existing.id !== "string") {
    throw new Error("Could not save the draft");
  }
  if (
    existing.status === "published" &&
    typeof existing.discovery_country_code === "string" &&
    existing.discovery_country_code
  ) {
    return { post: existing, created: false };
  }

  const walls = wallClockFromIso(input.selectedDatesIso);
  const clientInstants = walls.map((wall) =>
    wallTimeToUtc(wall, input.place.timeZone).utc.toISOString()
  );
  const placed = await supabase.rpc("set_post_discovery_place", {
    p_post_id: input.postId,
    p_place_id: input.place.geonameId,
    ...(walls.length
      ? { p_wall_clock: walls, p_client_instants: clientInstants }
      : {}),
  });
  if (placed.error) {
    throw new Error(
      `The draft was saved, but the city was not assigned. ${placed.error.message}`
    );
  }

  const published = await supabase.rpc("publish_draft_with_its_place", {
    p_post_id: input.postId,
  });
  if (published.error) {
    throw new Error(
      `The draft was saved. Publishing did not finish. ${published.error.message}`
    );
  }
  const publishedRow = (Array.isArray(published.data) ? published.data[0] : published.data) as {
    created?: boolean | null;
    status?: string | null;
  } | null;
  return {
    post: {
      ...existing,
      status: publishedRow?.status ?? "published",
      discovery_country_code: input.place.countryCode,
      discovery_timezone: input.place.timeZone,
    },
    created: publishedRow?.created === true,
  };
}

export function applyPublishingSchedule(selectedDatesIso: string[]): string[] {
  if (!GEOGRAPHIC_PUBLISHING_RPC_ENABLED) return selectedDatesIso;
  // The private dev server keeps the ordinary post payload unchanged.
  // The place RPC is also skipped there, so a rewritten clock would be stored
  // without the city that gives it meaning.
  if (developmentGeographicWriteBlocked()) return selectedDatesIso;
  const place = getPendingContentPlace();
  if (!place) return selectedDatesIso;
  return selectedDatesIso.map((iso) => reinterpretDeviceWallInZone(iso, place.timeZone));
}

export function reinterpretDeviceWallInZone(iso: string, eventZone: string): string {
  const instant = new Date(iso);
  return wallTimeToUtc(
    {
      year: instant.getFullYear(),
      month: instant.getMonth() + 1,
      day: instant.getDate(),
      hours: instant.getHours(),
      minutes: instant.getMinutes(),
    },
    eventZone
  ).utc.toISOString();
}

export async function readManagedPublishingCity(
  accountUserId: string
): Promise<ContentPlaceSelection | null> {
  if (!GEOGRAPHIC_PUBLISHING_RPC_ENABLED || !accountUserId) return null;
  const { supabase } = await import("./supabaseClient");
  const { data, error } = await supabase.rpc("get_managed_publishing_city", {
    p_user_id: accountUserId,
  });
  if (error) throw error;
  if (data == null) return null;
  const row = (Array.isArray(data) ? data[0] : data) as {
    publishing_place_id?: number | null;
    name?: string | null;
    admin1_name?: string | null;
    country_code?: string | null;
    timezone?: string | null;
  } | null;
  if (
    !row ||
    row.publishing_place_id == null ||
    !row.name ||
    !row.country_code ||
    !row.timezone
  ) {
    return null;
  }
  return {
    geonameId: row.publishing_place_id,
    name: row.name,
    admin1Name: row.admin1_name ?? null,
    countryCode: row.country_code,
    countryName: null,
    timeZone: row.timezone,
  };
}

export async function setManagedPublishingCity(
  accountUserId: string,
  place: ContentPlaceSelection
): Promise<{ saved: false; reason: "disabled" } | { saved: true }> {
  if (!GEOGRAPHIC_PUBLISHING_RPC_ENABLED) return { saved: false, reason: "disabled" };
  if (developmentGeographicWriteBlocked()) return { saved: false, reason: "disabled" };
  if (geographicLabOptIn()) await assertDisposableLabReady();
  const { supabase } = await import("./supabaseClient");
  const { error } = await supabase.rpc("set_managed_publishing_city", {
    p_user_id: accountUserId,
    p_place_id: place.geonameId,
  });
  if (error) throw error;
  return { saved: true };
}
