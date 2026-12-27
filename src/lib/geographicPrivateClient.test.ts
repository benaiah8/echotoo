import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  developmentGeographicWriteBlocked,
  GEOGRAPHIC_PRIVATE_CLIENT_ENABLED,
  GEOGRAPHIC_RELEASE_PERSISTENCE_ENABLED,
  geographicPersistenceLabEnabledFor,
  geographicPrivateClientEnabledFor,
} from "./featureFlags";
import { geographicDevPublishBlockedFor } from "./contentLocation";
import {
  GEOGRAPHIC_DISCOVERY_RPC_ENABLED,
  internationalDiscoveryClosed,
  isInternationalDiscoveryGated,
  publishDiscoveryIdentity,
  resetDiscoveryIdentityForTests,
} from "./discoveryRequest";
import { legacyDiscoveryIdentity } from "./discoveryIdentity";
import { DISCOVERY_LOCATION_UI_ENABLED } from "./discoveryLocationSelector";
import { CONTENT_LOCATION_UI_ENABLED, GEOGRAPHIC_PUBLISHING_RPC_ENABLED } from "./contentLocation";

describe("private geographic client", () => {
  it("is on for the standard development and production builds", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(GEOGRAPHIC_PRIVATE_CLIENT_ENABLED).toBe(false);
    expect(GEOGRAPHIC_DISCOVERY_RPC_ENABLED).toBe(false);
    expect(GEOGRAPHIC_PUBLISHING_RPC_ENABLED).toBe(false);
    expect(DISCOVERY_LOCATION_UI_ENABLED).toBe(false);
    expect(CONTENT_LOCATION_UI_ENABLED).toBe(false);
    expect(GEOGRAPHIC_RELEASE_PERSISTENCE_ENABLED).toBe(true);
    expect(geographicPrivateClientEnabledFor({ mode: "development" })).toBe(true);
    expect(geographicPrivateClientEnabledFor({ mode: "production" })).toBe(true);
    expect(geographicPrivateClientEnabledFor({ mode: "test" })).toBe(false);
    expect(geographicPrivateClientEnabledFor({ mode: "geographic-qa" })).toBe(false);
  });

  it("follows the persistence flag in development and production", () => {
    expect(
      developmentGeographicWriteBlocked({
        mode: "production",
        releasePersistence: false,
      })
    ).toBe(true);
    expect(
      developmentGeographicWriteBlocked({
        mode: "development",
        releasePersistence: false,
      })
    ).toBe(true);
    expect(
      developmentGeographicWriteBlocked({
        mode: "development",
        releasePersistence: true,
      })
    ).toBe(false);
    expect(
      geographicPersistenceLabEnabledFor({
        dev: false,
        mode: "production",
        localOptIn: "1",
      })
    ).toBe(false);
    expect(
      developmentGeographicWriteBlocked({
        mode: "production",
        releasePersistence: true,
      })
    ).toBe(false);
    expect(
      geographicDevPublishBlockedFor({
        clientEnabled: true,
        writesBlocked: true,
        dev: false,
        mode: "production",
      })
    ).toBe(false);
    expect(
      geographicDevPublishBlockedFor({
        clientEnabled: true,
        writesBlocked: true,
        dev: true,
        mode: "development",
      })
    ).toBe(true);
    const pkg = readFileSync("package.json", "utf8");
    expect(pkg).toContain(
      '"build": "node scripts/ensure-native-location-permissions.mjs && tsc -b && vite build"'
    );
    expect(pkg).toContain('"dev": "node scripts/ensure-native-location-permissions.mjs && vite"');
    expect(pkg).not.toContain("build:geographic-qa");
    expect(pkg).not.toContain("dev:nogeo");
    const iosPrep = readFileSync(".github/workflows/ios-build-prep.yml", "utf8");
    const testflight = readFileSync(".github/workflows/ios-testflight.yml", "utf8");
    expect(iosPrep).toContain("npm run build");
    expect(iosPrep).not.toContain("build:geographic-qa");
    expect(testflight).toContain("ECHOTOO_BUILD_TARGET: ios");
    expect(testflight).toContain("npm run build");
    expect(testflight).toContain("npx cap sync ios");
    expect(testflight).toContain("Google Play references found in iOS web assets");
    expect(testflight).toContain("exit 1");
    const release = readFileSync(
      "supabase/migrations/20270112120000_discovery_geography_eligibility.sql",
      "utf8"
    );
    const publishing = readFileSync(
      "supabase/migrations/20270113120000_geographic_content_publishing.sql",
      "utf8"
    );
    expect(release).toContain("SELECT false");
    expect(publishing).toContain("SELECT false");
    const android = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
    expect(android).toContain("android.permission.ACCESS_COARSE_LOCATION");
    expect(android).toContain("android.permission.ACCESS_FINE_LOCATION");
    const ios = readFileSync("ios/App/App/Info.plist", "utf8");
    expect(ios).toContain("NSLocationWhenInUseUsageDescription");
    expect(ios).toContain(
      "Allow location access to discover posts, events and people near you."
    );
    const permissions = readFileSync(
      "scripts/ensure-native-location-permissions.mjs",
      "utf8"
    );
    expect(permissions).toContain("ACCESS_FINE_LOCATION");
    expect(permissions).toContain("NSLocationWhenInUseUsageDescription");
    const selector = readFileSync("src/lib/discoveryLocationSelector.ts", "utf8");
    expect(selector).not.toContain('console.info("[discovery-location]"');
    expect(selector).not.toContain("noteLocationDiagnostic");
    const notice = readFileSync("src/lib/profileLocation.ts", "utf8");
    expect(notice).not.toContain(
      "This city can't be saved to your profile yet."
    );
    expect(notice).toContain('throw new Error("Couldn\'t save that city.")');
    const profileCity = readFileSync("src/lib/profileCity.ts", "utf8");
    expect(profileCity).not.toContain("profile city is not saved from the development server");
    expect(profileCity).not.toContain("import.meta.env.DEV");
    expect(profileCity).toContain("set_my_profile_city");
    const r8 = readFileSync("scripts/ensure-android-release-optimization.mjs", "utf8");
    expect(r8).toContain("minifyEnabled true");
    expect(r8).toContain("proguard-android-optimize.txt");
    expect(permissions).toContain("ensure-android-release-optimization.mjs");
  });

  it("records the closed international gate without treating a legacy call as closed", () => {
    resetDiscoveryIdentityForTests();
    expect(isInternationalDiscoveryGated({ message: "international discovery is not active" })).toBe(
      true
    );
    expect(internationalDiscoveryClosed()).toBe(false);
    publishDiscoveryIdentity({
      ...legacyDiscoveryIdentity,
      mode: "international",
      countryCode: "US",
      center: { latitude: 36.1699, longitude: -115.1398 },
      radiusMeters: 50000,
      placeId: 5506956,
      timeZone: "America/Los_Angeles",
    });
    expect(isInternationalDiscoveryGated({ message: "international discovery is not active" })).toBe(
      true
    );
    expect(internationalDiscoveryClosed()).toBe(true);
    publishDiscoveryIdentity(legacyDiscoveryIdentity);
    expect(internationalDiscoveryClosed()).toBe(false);
    resetDiscoveryIdentityForTests();
  });
});
