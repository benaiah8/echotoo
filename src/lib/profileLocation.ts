/**
 * Private profile-location choice. Ordinary development and production builds persist it.
 * Automatic mode uses a confirmed device city. A browsing city is never accepted here.
 */
import { developmentGeographicWriteBlocked } from "./featureFlags";
import { assertDisposableLabReady, geographicLabOptIn } from "./geographicLabGuard";
import { PROFILE_CITY_UPDATED_EVENT } from "./homeRefreshEvents";
import { patchCachedProfilePublicCity } from "./profileCache";
import { supabase } from "./supabaseClient";
import { readViewerBinding } from "./viewerIdentity";

export type ProfileLocationMode = "automatic" | "manual";

export type ProfileLocationPreference = {
  showOnProfile: boolean;
  mode: ProfileLocationMode;
  placeId: number | null;
  city: string | null;
  countryCode: string | null;
};

const DRAFT_PREFIX = "echotoo.profile.location.editor.v1:";

type DraftStore = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export function profileLocationDraftKey(authUserId: string): string {
  return `${DRAFT_PREFIX}${authUserId}`;
}

/** Editor-only choice. `published` stays false so this cannot be read as a public city. */
export function rememberProfileLocationDraft(
  authUserId: string,
  profileId: string,
  preference: ProfileLocationPreference,
  storage: DraftStore
): void {
  if (!authUserId || !profileId) return;
  storage.setItem(
    profileLocationDraftKey(authUserId),
    JSON.stringify({ ...preference, profileId, published: false })
  );
}

export function recallProfileLocationDraft(
  authUserId: string,
  profileId: string,
  storage: DraftStore
): ProfileLocationPreference | null {
  if (!authUserId || !profileId) return null;
  const raw = storage.getItem(profileLocationDraftKey(authUserId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ProfileLocationPreference> & {
      profileId?: string;
    };
    if (parsed.profileId !== profileId) return null;
    const placeId = parsed.placeId == null ? null : Number(parsed.placeId);
    return {
      showOnProfile: parsed.showOnProfile === true,
      mode: parsed.mode === "automatic" ? "automatic" : "manual",
      placeId: placeId != null && Number.isFinite(placeId) ? placeId : null,
      city: parsed.city == null ? null : String(parsed.city),
      countryCode: parsed.countryCode == null ? null : String(parsed.countryCode),
    };
  } catch {
    return null;
  }
}

export function forgetProfileLocationDraft(
  authUserId: string,
  storage: DraftStore
): void {
  if (!authUserId) return;
  storage.removeItem(profileLocationDraftKey(authUserId));
}

function draftStorage(): DraftStore | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

export function rememberOwnProfileLocationDraft(
  profileId: string,
  preference: ProfileLocationPreference
): void {
  const authUserId = readViewerBinding()?.authUserId;
  const storage = draftStorage();
  if (!authUserId || !storage) return;
  rememberProfileLocationDraft(authUserId, profileId, preference, storage);
}

export function recallOwnProfileLocationDraft(
  profileId: string
): ProfileLocationPreference | null {
  const authUserId = readViewerBinding()?.authUserId;
  const storage = draftStorage();
  if (!authUserId || !storage) return null;
  return recallProfileLocationDraft(authUserId, profileId, storage);
}

export function forgetOwnProfileLocationDraft(): void {
  const authUserId = readViewerBinding()?.authUserId;
  const storage = draftStorage();
  if (!authUserId || !storage) return;
  forgetProfileLocationDraft(authUserId, storage);
}

/** Vite's development server only. A production release build does not use this session check. */
export function profileLocationDevSession(env?: {
  dev: boolean;
  prod: boolean;
  mode: string;
}): boolean {
  const dev = env?.dev ?? import.meta.env.DEV === true;
  const prod = env?.prod ?? import.meta.env.PROD === true;
  const mode = env?.mode ?? import.meta.env.MODE;
  return dev === true && prod !== true && mode === "development";
}

/** Refuses the profile-city write while release persistence is off. */
export function profileLocationWritesDeferred(env?: {
  mode?: string;
  releasePersistence?: boolean;
}): boolean {
  return developmentGeographicWriteBlocked({
    mode: env?.mode ?? import.meta.env.MODE,
    releasePersistence: env?.releasePersistence,
  });
}

function conciseCountryName(name: string): string {
  const key = name.trim().toLowerCase();
  if (key === "united states of america") return "United States";
  if (key === "united kingdom of great britain and northern ireland") return "United Kingdom";
  return name.trim();
}

export function profileCountryName(code: string | null | undefined): string | null {
  const trimmed = code?.trim() ?? "";
  if (!trimmed) return null;
  const concise = conciseCountryName(trimmed);
  if (concise.toLowerCase() !== trimmed.toLowerCase()) return concise;
  if (!/^[A-Za-z]{2}$/.test(trimmed)) return concise;
  try {
    const name = new Intl.DisplayNames(["en"], { type: "region" }).of(trimmed.toUpperCase());
    if (!name || name.toUpperCase() === trimmed.toUpperCase()) return trimmed.toUpperCase();
    return conciseCountryName(name);
  } catch {
    return trimmed.toUpperCase();
  }
}
export function suggestShowOnProfile(mode: string): boolean {
  return mode === "unset";
}

export function deviceReadAllowed(permission: string): boolean {
  return permission !== "denied";
}

/** Automatic mode can publish only a confirmed device city. */
export function profilePlaceForMode(input: {
  mode: ProfileLocationMode;
  confirmedPlaceId: number | null;
  manualPlaceId: number | null;
  browsingPlaceId: number | null;
}): number | null {
  if (input.mode === "automatic") return input.confirmedPlaceId;
  return input.manualPlaceId;
}

/** A profile refresh stops waiting after the device read and city lookup. */
export const PROFILE_DEVICE_REFRESH_DEADLINE_MS = 12_000;

export type ProfileDeviceFailure =
  | "denied"
  | "timeout"
  | "unavailable"
  | "accuracy"
  | "country"
  | "network"
  | "offline"
  | "unsupported"
  | "insecure"
  | "unmatched";

export type ProfileDeviceRefresh =
  | { action: "ignore" }
  | { action: "keep"; reason: ProfileDeviceFailure }
  | {
      action: "apply";
      placeId: number;
      city: string | null;
      countryCode: string | null;
    };

/**
 * A profile automatic refresh uses only the device reading for this account.
 * A browsing city is not a substitute. A failed reading keeps the previous city.
 * Another account does not receive the result.
 */
export function decideProfileDeviceRefresh(input: {
  accountAtStart: string | null;
  accountNow: string | null;
  browsingPlaceId: number | null;
  preview:
    | { ok: true; placeId: number | null; city: string | null; countryCode: string | null }
    | { ok: false; reason: Exclude<ProfileDeviceFailure, "unmatched"> };
}): ProfileDeviceRefresh {
  if (input.accountNow !== input.accountAtStart) return { action: "ignore" };
  if (!input.preview.ok) return { action: "keep", reason: input.preview.reason };
  const placeId = profilePlaceForMode({
    mode: "automatic",
    confirmedPlaceId: input.preview.placeId,
    manualPlaceId: null,
    browsingPlaceId: input.browsingPlaceId,
  });
  if (placeId == null || !Number.isFinite(placeId) || placeId <= 0) {
    return { action: "keep", reason: "unmatched" };
  }
  return {
    action: "apply",
    placeId,
    city: input.preview.city,
    countryCode: input.preview.countryCode,
  };
}

/** Ends the profile wait when the shared location read does not settle. */
export function settleProfileRefreshWithin<T>(work: Promise<T>, fallback: T, ms: number): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

function readPreference(value: unknown): ProfileLocationPreference {
  const row = (value ?? {}) as Record<string, unknown>;
  const placeId = row.place_id == null ? null : Number(row.place_id);
  const showOnProfile = row.show_on_profile === true;
  // No saved city yet: start on Automatic. Do not treat the empty default as a manual choice.
  const unset = (placeId == null || !Number.isFinite(placeId) || placeId <= 0) && !showOnProfile;
  const mode = row.mode === "manual" && !unset ? "manual" : "automatic";
  return {
    showOnProfile,
    mode,
    placeId: placeId != null && Number.isFinite(placeId) && placeId > 0 ? placeId : null,
    city: row.city == null ? null : String(row.city),
    countryCode: row.country_code == null ? null : String(row.country_code),
  };
}

let preferenceMemory: { userId: string; value: ProfileLocationPreference } | null = null;
let preferenceRead: { userId: string; promise: Promise<ProfileLocationPreference | null> } | null = null;

function preferenceAccountId(): string {
  return readViewerBinding()?.authUserId ?? "";
}

export function rememberResolvedProfileLocation(value: ProfileLocationPreference): void {
  const userId = preferenceAccountId();
  if (!userId) return;
  preferenceMemory = { userId, value };
}

async function fetchProfileLocation(): Promise<ProfileLocationPreference | null> {
  const { data, error } = await supabase.rpc("get_my_profile_location");
  if (error) return null;
  if (data == null) {
    return {
      showOnProfile: false,
      mode: "automatic",
      placeId: null,
      city: null,
      countryCode: null,
    };
  }
  return readPreference(data);
}

export async function readProfileLocation(): Promise<ProfileLocationPreference | null> {
  const userId = preferenceAccountId();
  if (preferenceMemory && preferenceMemory.userId === userId && userId) {
    return preferenceMemory.value;
  }
  if (preferenceRead && preferenceRead.userId === userId) return preferenceRead.promise;
  const promise = fetchProfileLocation()
    .then((value) => {
      if (value && preferenceAccountId() === userId && userId) {
        preferenceMemory = { userId, value };
      }
      return value;
    })
    .finally(() => {
      if (preferenceRead?.promise === promise) preferenceRead = null;
    });
  preferenceRead = { userId, promise };
  return promise;
}

export async function saveProfileLocation(input: {
  show: boolean;
  mode: ProfileLocationMode;
  placeId: number | null;
}): Promise<ProfileLocationPreference> {
  if (profileLocationWritesDeferred()) {
    throw new Error("Couldn't save that city.");
  }
  if (geographicLabOptIn()) await assertDisposableLabReady();
  if (input.show && input.placeId == null) {
    throw new Error("Choose a city before showing it on your profile.");
  }
  const placeId = profilePlaceForMode({
    mode: input.mode,
    confirmedPlaceId: input.mode === "automatic" ? input.placeId : null,
    manualPlaceId: input.mode === "manual" ? input.placeId : null,
    browsingPlaceId: null,
  });
  const { data, error } = await supabase.rpc("set_my_profile_location", {
    p_show: input.show,
    p_mode: input.mode,
    p_place_id: placeId,
  });
  if (error) throw error;
  const saved = readPreference(data);
  rememberResolvedProfileLocation(saved);
  return saved;
}

export type PublicProfileCity = {
  profileId: string;
  profile_place_id: number | null;
  profile_city: string | null;
  profile_country_code: string | null;
};

/** Update the cached public city without reloading profile feeds. */
export function publishProfileCityRefresh(city: PublicProfileCity): void {
  patchCachedProfilePublicCity(city.profileId, {
    profile_place_id: city.profile_place_id,
    profile_city: city.profile_city,
    profile_country_code: city.profile_country_code,
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PROFILE_CITY_UPDATED_EVENT, { detail: city }));
  }
}
