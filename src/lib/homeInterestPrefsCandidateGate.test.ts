import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(rel, "utf8");
}

describe("ordinary-build interest preference availability", () => {
  it("includes interest preferences without a candidate activation flag", () => {
    const vite = read("vite.config.ts");
    const vitest = read("vitest.config.ts");
    const testflight = read(".github/workflows/ios-testflight.yml");
    const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
    const home = read("src/pages/HomePage.tsx");
    const post = read("src/components/Post.tsx");

    expect(existsSync("src/lib/homeInterestPrefsGate.ts")).toBe(false);
    expect(vite).not.toContain("ECHOTOO_INTEREST_PREFS_CANDIDATE");
    expect(vite).not.toContain("__ECHOTOO_NATIVE_CANDIDATE__");
    expect(vite).not.toContain("INCLUDE_INTEREST_PREFS_CANDIDATE");
    expect(vitest).not.toContain("__ECHOTOO_NATIVE_CANDIDATE__");
    expect(testflight).not.toContain("interest_prefs_candidate");
    expect(testflight).not.toContain("ECHOTOO_INTEREST_PREFS_CANDIDATE");
    expect(testflight).toContain("uses: actions/checkout@v4");
    expect(testflight).not.toContain("ref: main");
    expect(testflight).toContain("Selected SHA:");
    expect(home).toContain("getMyInterestPreferences");
    expect(home).not.toContain("isHomeInterestPrefsBackendEnabled");
    expect(overlay).toContain("saveMyInterestPreferences");
    expect(overlay).toContain("preferencesCanPersist");
    expect(overlay).not.toContain("Saving unlocks after the Interests update is enabled");
    expect(post).toContain("showInterestPreferences");
    expect(post).not.toContain("isHomeInterestPrefsBackendEnabled");
  });

  it("does not tie preference availability to stability diagnostics", () => {
    const vite = read("vite.config.ts");
    const testflight = read(".github/workflows/ios-testflight.yml");
    expect(vite).toContain("INCLUDE_IOS_STABILITY_DIAGNOSTICS");
    expect(vite).toContain('process.env.ECHOTOO_IOS_STABILITY_DIAGNOSTICS === "1"');
    expect(testflight).not.toContain("ECHOTOO_IOS_STABILITY_DIAGNOSTICS: 1");
    expect(testflight).not.toContain("ECHOTOO_IOS_STABILITY_DIAGNOSTICS:1");
  });
});
