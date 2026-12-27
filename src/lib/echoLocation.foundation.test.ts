import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("native iOS location plugin", () => {
  it("registers a foreground CoreLocation plugin and does not use WKWebView geolocation on native iOS", () => {
    const plugin = readFileSync("ios/App/App/plugins/EchoLocation/EchoLocationPlugin.swift", "utf8");
    const view = readFileSync("ios/App/App/MyViewController.swift", "utf8");
    const project = readFileSync("ios/App/App.xcodeproj/project.pbxproj", "utf8");
    const plist = readFileSync("ios/App/App/Info.plist", "utf8");
    const reader = readFileSync("src/lib/discoveryLocation.ts", "utf8");
    const native = readFileSync("src/lib/nativeIosLocation.ts", "utf8");
    const map = readFileSync("src/components/LocationPickerGoogle.tsx", "utf8");
    const android = readFileSync("android/app/src/main/java/com/experience/app/MainActivity.java", "utf8");

    expect(plugin).toContain("requestWhenInUseAuthorization");
    expect(plugin).toContain("requestLocation()");
    expect(plugin).not.toContain("allowsBackgroundLocationUpdates");
    expect(plugin).not.toContain("startMonitoringSignificantLocationChanges");
    expect(plugin).toContain("kCLLocationAccuracyHundredMeters");
    expect(view).toContain("bridge?.registerPluginInstance(EchoLocationPlugin())");
    expect(project).toContain("EchoLocationPlugin.swift in Sources");
    expect(plist).toContain("NSLocationWhenInUseUsageDescription");
    expect(plist).not.toContain("NSLocationAlways");
    expect(plist).not.toContain("UIBackgroundModes");
    expect(reader).toContain("usesNativeIosLocation()");
    expect(native).toContain("EchoLocation.getCurrentPosition");
    expect(native).not.toContain("navigator.geolocation");
    expect(map).toContain("readDeviceFixReport");
    expect(map).not.toContain("navigator.geolocation");
    expect(android).not.toContain("EchoLocation");
  });
});
