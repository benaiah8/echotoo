import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  decideProfileDeviceRefresh,
  deviceReadAllowed,
  forgetProfileLocationDraft,
  profileCountryName,
  profileLocationDevSession,
  profileLocationWritesDeferred,
  profilePlaceForMode,
  recallProfileLocationDraft,
  rememberProfileLocationDraft,
  settleProfileRefreshWithin,
  suggestShowOnProfile,
  PROFILE_DEVICE_REFRESH_DEADLINE_MS,
  type ProfileLocationPreference,
} from "./profileLocation";
import {
  closeDiscoveryLocationSheet,
  openDiscoveryLocationSheet,
  registerDiscoveryLocationFiltersCloser,
} from "./discoveryLocationSheet";

const preference = readFileSync(
  "supabase/migrations/20270115143000_profile_location_preference.sql",
  "utf8"
);

describe("profile location choice", () => {
  it("offers show-on-profile only before a browsing location exists", () => {
    expect(suggestShowOnProfile("unset")).toBe(true);
    expect(suggestShowOnProfile("legacy")).toBe(false);
    expect(suggestShowOnProfile("ethiopia")).toBe(false);
    expect(suggestShowOnProfile("international")).toBe(false);
  });

  it("defaults an unset profile location to automatic and does not read the device on open", () => {
    const profile = readFileSync("src/lib/profileLocation.ts", "utf8");
    const field = readFileSync("src/components/profile/ProfilePublicCityField.tsx", "utf8");
    expect(profile).toContain('mode: "automatic"');
    expect(profile).toContain('row.mode === "manual" && !unset ? "manual" : "automatic"');
    expect(field).toContain('recallOwnProfileLocationDraft(profileId)?.mode ?? "automatic"');
    const mount = field.slice(
      field.indexOf("useEffect(() => {"),
      field.indexOf("useEffect(() => {", field.indexOf("useEffect(() => {") + 1)
    );
    expect(mount).toContain("readProfileLocation");
    expect(mount).not.toContain("previewCurrentLocation");
    expect(mount).not.toContain("updateFromDevice");
  });

  it("does not ask for the device again after permission is denied", () => {
    expect(deviceReadAllowed("denied")).toBe(false);
    expect(deviceReadAllowed("granted")).toBe(true);
    expect(deviceReadAllowed("unknown")).toBe(true);
  });

  it("keeps a browsing city out of automatic and manual profile location", () => {
    expect(
      profilePlaceForMode({
        mode: "automatic",
        confirmedPlaceId: 344979,
        manualPlaceId: 5506956,
        browsingPlaceId: 4005539,
      })
    ).toBe(344979);
    expect(
      profilePlaceForMode({
        mode: "automatic",
        confirmedPlaceId: null,
        manualPlaceId: 5506956,
        browsingPlaceId: 4005539,
      })
    ).toBeNull();
    expect(
      profilePlaceForMode({
        mode: "manual",
        confirmedPlaceId: 344979,
        manualPlaceId: 5506956,
        browsingPlaceId: 4005539,
      })
    ).toBe(5506956);
  });

  it("stores a private choice and clears the public city when it is hidden", () => {
    expect(preference).toContain("show_on_profile boolean NOT NULL DEFAULT false");
    expect(preference).toContain("CHECK (mode IN ('automatic', 'manual'))");
    expect(preference).toContain("ENABLE ROW LEVEL SECURITY");
    expect(preference).toContain("REVOKE ALL ON TABLE public.profile_location_preferences FROM PUBLIC, anon, authenticated");
    expect(preference).toContain("REVOKE ALL ON FUNCTION public.set_my_profile_location(boolean, text, integer) FROM PUBLIC, anon");
    expect(preference).toContain("GRANT EXECUTE ON FUNCTION public.set_my_profile_location(boolean, text, integer) TO authenticated");
    expect(preference).toContain("profile_city = NULL");
    expect(preference).toContain("'city', place.name");
    expect(preference).toContain("IF p_show THEN");
    expect(preference).not.toContain("user_discovery_preferences");
    expect(preference).not.toContain("latitude");
    expect(preference).not.toContain("longitude");
    const apply = readFileSync("scripts/apply-profile-location-preference.ps1", "utf8");
    expect(apply).toContain("20270115143000");
    expect(apply).toContain("-ConfirmApply");
    expect(apply).toContain("Plan only. Re-run with -ConfirmApply to connect. No connection was opened.");
    expect(apply).toContain("discovery_international_");
    expect(apply).not.toContain("DATABASE_URL=");
  });

  it("keeps a failed profile-city save visible and does not publish it", () => {
    const field = readFileSync("src/components/profile/ProfilePublicCityField.tsx", "utf8");
    expect(field).not.toContain("This city can't be saved to your profile yet.");
    expect(field).toContain("Couldn't save that city.");
    expect(field).toContain("Set current location");
    expect(field).toContain("Finding your city…");
    expect(field).toContain('ariaLabel="Automatic location"');
    expect(field).toContain('ariaLabel="Show on profile"');
    expect(field).toContain("aria-label={ariaLabel}");
    expect(field).toContain("aria-pressed");
    expect(field).toContain("#8d6a45");
    expect(field).toContain("forgetOwnProfileLocationDraft");
    expect(field).toContain("recallOwnProfileLocationDraft");
    expect(field).not.toContain("rememberOwnProfileLocationDraft");
    expect(field).not.toContain("PrimaryToggle");
    expect(field).toContain('mode: "automatic"');
    expect(field).not.toContain("useEffect(() => {\n    void updateFromDevice");
    const mountEffect = field.slice(field.indexOf("useEffect(() => {"), field.indexOf("useEffect(() => {", field.indexOf("useEffect(() => {") + 1));
    expect(mountEffect).toContain("readProfileLocation");
    expect(mountEffect).not.toContain("previewCurrentLocation");
    expect(mountEffect).not.toContain("updateFromDevice");
    const applied = field.indexOf("setCity(label.city)");
    const reverted = field.indexOf("setCity(previous.city)");
    expect(applied).toBeGreaterThan(-1);
    expect(reverted).toBeGreaterThan(applied);
    expect(field).toContain("profilePlaceForMode");
    expect(field).not.toContain("commitDiscoverySelection");
    expect(field).not.toContain("selectDiscoveryCity");
    expect(field).toContain("deviceReadAllowed");
    expect(profileCountryName("ET")).toBe("Ethiopia");
    expect(profileCountryName("US")).toBe("United States");
    expect(profileCountryName("United States of America")).toBe("United States");
    expect(profileCountryName("Ethiopia")).toBe("Ethiopia");
    expect(profileLocationDevSession({ dev: true, prod: false, mode: "development" })).toBe(true);
    expect(profileLocationDevSession({ dev: false, prod: true, mode: "production" })).toBe(false);
    expect(profileLocationDevSession({ dev: true, prod: false, mode: "production" })).toBe(false);
    expect(profileLocationWritesDeferred({ mode: "development", releasePersistence: false })).toBe(true);
    expect(profileLocationWritesDeferred({ mode: "development", releasePersistence: true })).toBe(false);
    expect(profileLocationWritesDeferred({ mode: "production", releasePersistence: false })).toBe(true);
    expect(profileLocationWritesDeferred({ mode: "production" })).toBe(false);
    expect(profileLocationWritesDeferred({ mode: "production", releasePersistence: true })).toBe(false);
    expect(field).toContain("showOnProfile ?? false");
    expect(field).toContain("next.show === showOnProfile && next.mode === mode && next.placeId === placeId");
    expect(field).not.toContain("PROFILE_TAB_REFRESH_EVENT");
    expect(field).toContain("canonicalDiscoveryCityTitle");
    expect(field).toContain("searchRef.current?.blur()");
    expect(field).toContain('mode: "manual"');
    expect(field).toContain("bg-[color-mix(in_oklab,var(--text)_8%,transparent)]");
    const cityLabel = field.slice(field.indexOf("data-profile-city-label"), field.indexOf("data-profile-city-label") + 180);
    expect(cityLabel).not.toContain("truncate");
    expect(field).toContain("Search custom city");
    expect(field).toContain("publishProfileCityRefresh");
    const sheet = readFileSync("src/components/discovery/DiscoveryLocationSheet.tsx", "utf8");
    expect(sheet).toContain("const [showOnProfile, setShowOnProfile] = useState(false)");
    expect(sheet).toContain("if (!suggestProfileCity || !showOnProfile || placeId == null) return");
    expect(sheet).toContain("This stays off until you turn it on.");
    expect(field).not.toContain("Set custom location");
    expect(field).toContain("#7c6bf2");
    expect(field).toContain("bg-white");
    expect(field).toContain("app-light:bg-neutral-950");
    const identity = readFileSync("src/components/profile/ProfileIdentityRow.tsx", "utf8");
    expect(identity).toContain("ProfilePublicLocationPill");
    expect(identity).toContain("if (!place) return null");
    expect(identity).toContain("rounded-full");
    expect(identity).toContain("PiMapPin");
    expect(identity).toContain("app-light:text-[#3f2f9a]");
    expect(identity).not.toContain("basis-full");
    expect(identity).not.toContain("recallOwnProfileLocationDraft");
    const own = readFileSync("src/pages/OwnProfilePage.tsx", "utf8");
    const other = readFileSync("src/pages/OtherProfilePage.tsx", "utf8");
    expect(own.indexOf("<ProfilePublicLocationPill")).toBeLessThan(own.indexOf("<ProfilePhotoHero"));
    expect(other.indexOf("<ProfilePublicLocationPill")).toBeLessThan(other.indexOf("<ProfilePhotoHero"));
    expect(own.indexOf("<ProfileIdentityRow")).toBeGreaterThan(own.indexOf("<ProfilePhotoHero"));
    expect(other.indexOf("<ProfileIdentityRow")).toBeGreaterThan(other.indexOf("<ProfilePhotoHero"));
    const editor = readFileSync("src/components/profile/FullScreenProfileCreation.tsx", "utf8");
    const footer = editor.slice(editor.indexOf("Footer - fixed at bottom"), editor.indexOf("Footer - fixed at bottom") + 700);
    expect(footer).toContain('background: "var(--gradient-from-bottom)"');
    expect(footer).not.toContain("border-t");
  });
});

describe("profile automatic refresh", () => {
  it("previews the device city and ignores the browsing city", () => {
    expect(
      decideProfileDeviceRefresh({
        accountAtStart: "account-a",
        accountNow: "account-a",
        browsingPlaceId: 5506956,
        preview: { ok: true, placeId: 344979, city: "Addis Ababa", countryCode: "ET" },
      })
    ).toEqual({
      action: "apply",
      placeId: 344979,
      city: "Addis Ababa",
      countryCode: "ET",
    });
  });

  it("keeps the previous city when the device times out or is unavailable", () => {
    expect(
      decideProfileDeviceRefresh({
        accountAtStart: "account-a",
        accountNow: "account-a",
        browsingPlaceId: 5506956,
        preview: { ok: false, reason: "timeout" },
      })
    ).toEqual({ action: "keep", reason: "timeout" });
    expect(
      decideProfileDeviceRefresh({
        accountAtStart: "account-a",
        accountNow: "account-a",
        browsingPlaceId: null,
        preview: { ok: false, reason: "unavailable" },
      })
    ).toEqual({ action: "keep", reason: "unavailable" });
  });

  it("keeps the previous city when permission is denied", () => {
    expect(
      decideProfileDeviceRefresh({
        accountAtStart: "account-a",
        accountNow: "account-a",
        browsingPlaceId: 344979,
        preview: { ok: false, reason: "denied" },
      })
    ).toEqual({ action: "keep", reason: "denied" });
  });

  it("drops a reading that finishes for a different account", () => {
    expect(
      decideProfileDeviceRefresh({
        accountAtStart: "account-a",
        accountNow: "account-b",
        browsingPlaceId: null,
        preview: { ok: true, placeId: 344979, city: "Addis Ababa", countryCode: "ET" },
      })
    ).toEqual({ action: "ignore" });
  });

  it("does not invent a city when the reading has no place", () => {
    expect(
      decideProfileDeviceRefresh({
        accountAtStart: "account-a",
        accountNow: "account-a",
        browsingPlaceId: 5506956,
        preview: { ok: true, placeId: null, city: null, countryCode: "ET" },
      })
    ).toEqual({ action: "keep", reason: "unmatched" });
  });

  it("ends a refresh that never returns", async () => {
    vi.useFakeTimers();
    try {
      const pending = settleProfileRefreshWithin(
        new Promise(() => undefined),
        "timeout",
        PROFILE_DEVICE_REFRESH_DEADLINE_MS
      );
      await vi.advanceTimersByTimeAsync(PROFILE_DEVICE_REFRESH_DEADLINE_MS);
      await expect(pending).resolves.toBe("timeout");
    } finally {
      vi.useRealTimers();
    }
  });

  it("resolves the field from a fresh device read and always ends the wait", () => {
    const field = readFileSync("src/components/profile/ProfilePublicCityField.tsx", "utf8");
    expect(field).toContain("decideProfileDeviceRefresh");
    expect(field).toContain("settleProfileRefreshWithin");
    expect(field).toContain("previewCurrentLocation");
    expect(field).not.toContain("rememberedDevice");
    const refresh = field.slice(field.indexOf("async function updateFromDevice"), field.indexOf("function chooseManual"));
    expect(refresh).toContain("finally");
    expect(refresh).toContain("setLocating(false)");
    expect(refresh).not.toContain("getConfirmedDeviceLocation");
  });
});

describe("account-scoped profile location draft", () => {
  function memory() {
    const bag = new Map<string, string>();
    return {
      getItem: (key: string) => bag.get(key) ?? null,
      setItem: (key: string, value: string) => {
        bag.set(key, value);
      },
      removeItem: (key: string) => {
        bag.delete(key);
      },
    };
  }

  const saved: ProfileLocationPreference = {
    showOnProfile: false,
    mode: "manual",
    placeId: 344979,
    city: "Addis Ababa",
    countryCode: "ET",
  };

  it("restores one account's editor choice and hides it from another profile", () => {
    const storage = memory();
    rememberProfileLocationDraft("account-a", "profile-a", saved, storage);
    expect(recallProfileLocationDraft("account-a", "profile-a", storage)).toEqual(saved);
    expect(recallProfileLocationDraft("account-b", "profile-a", storage)).toBeNull();
    expect(recallProfileLocationDraft("account-a", "profile-b", storage)).toBeNull();
    expect(storage.getItem("echotoo.profile.location.editor.v1:account-a")).toContain(
      '"published":false'
    );
    forgetProfileLocationDraft("account-a", storage);
    expect(recallProfileLocationDraft("account-a", "profile-a", storage)).toBeNull();
  });
});

describe("location sheet replaces the open filter sheet", () => {
  it("closes the last open filter sheet and leaves the earlier one registered", () => {
    const closed: string[] = [];
    const releaseHome = registerDiscoveryLocationFiltersCloser(() => closed.push("home"));
    const releasePeople = registerDiscoveryLocationFiltersCloser(() => closed.push("people"));
    openDiscoveryLocationSheet({ coverFilters: true });
    closeDiscoveryLocationSheet();
    expect(closed).toEqual(["people"]);
    releasePeople();
    openDiscoveryLocationSheet({ coverFilters: true });
    closeDiscoveryLocationSheet();
    expect(closed).toEqual(["people", "home"]);
    releaseHome();
  });

  it("leaves filters open when location was not covering them", () => {
    const closed: string[] = [];
    const release = registerDiscoveryLocationFiltersCloser(() => closed.push("people"));
    openDiscoveryLocationSheet();
    closeDiscoveryLocationSheet();
    expect(closed).toEqual([]);
    release();
  });
});
