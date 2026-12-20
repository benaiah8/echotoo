/**
 * @vitest-environment jsdom
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PeoplePhotoBrowseRequired from "./PeoplePhotoBrowseRequired";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE_ID = "61ed1cb3-ba77-4a2c-9fe0-e8b494501b59";
const USER_ID = "035c847b-0048-4fc7-9cef-0b504153cce4";

vi.mock("../../lib/resolveViewerProfileForPhotoPrompt", () => ({
  getCachedViewerProfileForPhotoPrompt: vi.fn(() => ({
    profileId: PROFILE_ID,
    userId: USER_ID,
    photos: [],
  })),
}));

vi.mock("../../lib/peoplePhotoBrowseGate", () => ({
  syncPeoplePhotoBrowseGateWithEligibility: vi.fn(),
}));

vi.mock("../../lib/publishedMedia", () => ({
  usePublishedVideoObscuringOverlay: vi.fn(),
}));

vi.mock("../../lib/androidPostDetailModalBack", () => ({
  subscribeAndroidHardwareBack: vi.fn(() => () => {}),
}));

vi.mock("../profile/ProfilePhotoQuickSetup", () => ({
  default: function MockQuickSetup() {
    return createElement("div", { "data-testid": "mock-quick-setup" });
  },
}));

describe("PeoplePhotoBrowseRequired contrast presentation", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it("renders the required accent with the shared readable token and keeps frost", () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root.render(
        createElement(PeoplePhotoBrowseRequired, { userId: USER_ID, open: true }),
      );
    });

    const overlay = host.querySelector("[data-people-photo-browse-required]");
    const title = host.querySelector("#people-photo-browse-required-title");
    const accent = title?.querySelector("span");
    const add = host.querySelector<HTMLButtonElement>(
      '[data-people-photo-browse-required-add="true"]',
    );

    expect(overlay?.getAttribute("data-ios-frost")).toBe("");
    expect((overlay as HTMLElement | null)?.style.backdropFilter).toBe(
      "blur(10px)",
    );
    expect(title?.textContent).toContain("add a profile photo");
    expect(accent?.className).toContain("text-[var(--brand-readable)]");
    expect(title?.className).toContain(
      "app-light:bg-[color-mix(in_oklab,var(--bg)_96%,transparent)]",
    );
    expect(add?.className).toContain("app-light:text-[var(--brand)]");
    expect(overlay?.getAttribute("data-people-photo-browse-eligible")).toBe(
      "false",
    );

    act(() => {
      add!.click();
    });
    expect(host.querySelector('[data-testid="mock-quick-setup"]')).toBeTruthy();
    expect(
      overlay?.getAttribute("data-people-photo-browse-setup"),
    ).toBe("true");
  });
});
