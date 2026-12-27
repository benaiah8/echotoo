import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(rel, "utf8");
}

describe("interest preference candidate gate", () => {
  it("keeps Vitest and ordinary public builds off", () => {
    const gate = read("src/lib/homeInterestPrefsGate.ts");
    const vite = read("vite.config.ts");
    const vitest = read("vitest.config.ts");
    const testflight = read(".github/workflows/ios-testflight.yml");

    expect(gate).toContain('import.meta.env.DEV === true && import.meta.env.MODE === "development"');
    expect(gate).toContain("__ECHOTOO_NATIVE_CANDIDATE__");
    expect(vite).toContain('process.env.ECHOTOO_INTEREST_PREFS_CANDIDATE === "1"');
    expect(vite).toContain("INCLUDE_INTEREST_PREFS_CANDIDATE");
    expect(vite).toContain("__ECHOTOO_NATIVE_CANDIDATE__: JSON.stringify(INCLUDE_INTEREST_PREFS_CANDIDATE)");
    expect(vite).not.toContain("__ECHOTOO_NATIVE_CANDIDATE__: JSON.stringify(IS_IOS_BUILD || IS_ANDROID_BUILD)");
    expect(vitest).toContain('__ECHOTOO_NATIVE_CANDIDATE__: "false"');
    expect(testflight).toContain("interest_prefs_candidate");
    expect(testflight).toContain("default: false");
    expect(testflight).toContain("ECHOTOO_INTEREST_PREFS_CANDIDATE:");
    expect(testflight).not.toContain("ECHOTOO_IOS_STABILITY_DIAGNOSTICS: 1");
    expect(testflight).not.toContain("ECHOTOO_IOS_STABILITY_DIAGNOSTICS:1");
  });

  it("does not tie preference activation to stability diagnostics", () => {
    const vite = read("vite.config.ts");
    const gate = read("src/lib/homeInterestPrefsGate.ts");
    expect(vite).toContain("INCLUDE_IOS_STABILITY_DIAGNOSTICS");
    expect(vite).toContain('process.env.ECHOTOO_IOS_STABILITY_DIAGNOSTICS === "1"');
    expect(gate).not.toContain("STABILITY");
    expect(gate).not.toContain("DIAGNOSTICS");
  });
});
