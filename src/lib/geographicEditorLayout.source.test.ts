import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(rel, "utf8");
}

describe("geographic editor keyboard and layout", () => {
  const location = read("src/components/discovery/DiscoveryLocationSheet.tsx");
  const picker = read("src/components/create/ContentCityField.tsx");
  const settings = read("src/components/create/CreateFinalizeSettingsSheet.tsx");
  const groupUp = read("src/components/ui/GroupUpActiveOverlay.tsx");

  it("sizes the location sheet from content and lifts with the shared keyboard inset", () => {
    expect(location).toContain("liftWithKeyboard");
    expect(location).not.toContain("useCreateKeyboardInset");
    expect(location).not.toContain("78dvh");
    expect(location).not.toContain("22rem");
    expect(location).toContain("max-h-40");
    expect(location).toContain('scrollLockMode="android-overflow"');
    expect(location).toContain("backdropBlur={false}");
    expect(location).toContain("contentOwnsSafeArea");
    expect(location).not.toContain("marginBottom:");
    expect(location).not.toContain("useLayoutEffect");
    expect(location).toContain("if (document.activeElement === event.currentTarget) return;");
    expect(location).toContain("focus({ preventScroll: true })");
    expect(groupUp).toContain("liftWithKeyboard");
    expect(groupUp).toContain("shrinkSheetToContent");
    expect(groupUp).toContain("if (document.activeElement === el) return;");
    expect(groupUp).toContain("focus({ preventScroll: true })");
    expect(location).toContain('data-discovery-location-results="true"');
    expect(location).toContain('data-discovery-current-location="true"');
    expect(location).not.toContain("max-h-52");
  });

  it("focuses Search cities from the location card without nesting the info button", () => {
    const location = read("src/components/discovery/DiscoveryLocationSheet.tsx");
    expect(location).toContain("const searchRef = useRef<HTMLInputElement>(null);");
    expect(location).toContain("focusSearchFromCard");
    expect(location).toContain("onPointerDown={onSummaryPointerDown}");
    expect(location).toContain("onClick={onSummaryClick}");
    expect(location).toContain("onKeyDown={onSummaryKeyDown}");
    expect(location).toContain("tabIndex={0}");
    expect(location).toContain('data-discovery-location-info="true"');
    expect(location).toContain("event.stopPropagation()");
    expect(location).toContain("isDiscoveryLocationInfoTarget");
    expect(location).not.toContain('role="button"');
    const summary = location.slice(
      location.indexOf('data-discovery-location-summary='),
      location.indexOf("suggestProfileCity ?")
    );
    expect(summary).toContain("<h2");
    expect(summary).toContain('aria-label="About this location"');
    expect(summary).toContain('data-discovery-location-info="true"');
  });

  it("keeps the Create city search on the same focus contract without a duplicate heading", () => {
    const pickerBody = picker.slice(
      picker.indexOf("export function ContentCityPicker"),
      picker.indexOf("function readDevicePlaceId")
    );
    expect(picker).toContain("if (document.activeElement === event.currentTarget) return;");
    expect(picker).toContain("focus({ preventScroll: true })");
    expect(pickerBody).not.toContain("autoFocus");
    expect(pickerBody).not.toContain("Post location");
    expect(picker).toContain('data-content-city-current="true"');
    expect(picker).toContain('data-content-city-results="true"');
    expect(picker).toContain("text-[var(--brand)]");
    expect(settings).toContain('pickingCity ? "Post location" : "Settings"');
    expect(settings).toContain("bodyScrollable={!pickingCity}");
    expect(settings).toContain("liftWithKeyboard");
    expect(settings).not.toContain("max-h-[calc(100dvh-env(safe-area-inset-top,0px)");
    expect(picker).toContain("max-h-64");
    const filters = read("src/components/home/HomeFiltersOverlay.tsx");
    const people = read("src/pages/people/PeopleFilterSheet.tsx");
    const publish = read("src/lib/createFlowPublish.ts");
    const profile = read("src/lib/profileLocation.ts");
    expect(filters).toContain('useOverlayBackgroundScrollLock(open, "android-overflow")');
    expect(people).toContain('useOverlayBackgroundScrollLock(open, "android-overflow")');
    expect(publish).not.toContain("development session");
    expect(profile).not.toContain("development session");
    expect(profile).not.toContain("This city can't be saved to your profile yet.");
  });
});
