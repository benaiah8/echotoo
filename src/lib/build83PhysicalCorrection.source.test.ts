import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("Build 83 physical correction contracts", () => {
  it("keeps content-visibility and adds a 2px feed paint allowance", () => {
    const css = read("src/index.css");
    expect(css).toContain("content-visibility: auto");
    expect(css).toContain("padding-inline: 2px");
    expect(css).toContain("margin-inline: -2px");
  });

  it("draws Current Location loading on the existing location card outline", () => {
    const sheet = read("src/components/discovery/DiscoveryLocationSheet.tsx");
    const css = read("src/index.css");
    expect(sheet).toContain('data-discovery-location-loading-outline="true"');
    expect(sheet).toContain("absolute inset-0 rounded-2xl");
    expect(sheet).toContain("Finding location");
    expect(sheet).toContain("presentDiscoveryLocationSaveNotice");
    expect(sheet).not.toContain(
      "Location applied on this device. Saving is still in progress.",
    );
    expect(css).toContain(".discovery-location-loading-outline");
    expect(css).toContain("discovery-location-outline-travel");
    expect(css).not.toContain("discovery-location-outline-pulse");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });

  it("keeps request promotion semantics", () => {
    const page = read("src/pages/messages/DirectMessagePage.tsx");
    expect(page).toContain("shouldPromoteRequestAfterReply");
    expect(page).toContain("patchDmInboxIsRequest");
    expect(page).toContain("scrollPadBottomFadePx: CONVERSATION_BOTTOM_FADE_PX");
  });
});
