/**
 * @vitest-environment jsdom
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PeoplePhotoBrowseRequired, {
  PEOPLE_PHOTO_BROWSE_CONTINUE_DISCOVER_LABEL,
} from "./PeoplePhotoBrowseRequired";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE_ID = "61ed1cb3-ba77-4a2c-9fe0-e8b494501b59";
const USER_ID = "035c847b-0048-4fc7-9cef-0b504153cce4";
const UPLOADED =
  "035c847b-0048-4fc7-9cef-0b504153cce4/avatar/5faee609-aeb3-4e0c-884f-81e83462c010.webp";

vi.mock("../../lib/resolveViewerProfileForPhotoPrompt", () => ({
  getCachedViewerProfileForPhotoPrompt: vi.fn(() => ({
    profileId: PROFILE_ID,
    userId: USER_ID,
    photos: [UPLOADED],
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

describe("PeoplePhotoBrowseRequired — Continue to Discover", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  function mount(open: boolean) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root.render(
        createElement(PeoplePhotoBrowseRequired, { userId: USER_ID, open }),
      );
    });
  }

  it("8. Continue to Discover appears only when eligible and setup is open", () => {
    mount(true);
    const add = host.querySelector<HTMLButtonElement>(
      '[data-people-photo-browse-required-add="true"]',
    );
    expect(add).toBeTruthy();
    act(() => {
      add!.click();
    });
    const continueBtn = host.querySelector(
      '[data-people-photo-browse-continue-discover="true"]',
    );
    expect(continueBtn?.textContent).toBe(
      PEOPLE_PHOTO_BROWSE_CONTINUE_DISCOVER_LABEL,
    );
    expect(host.textContent).not.toMatch(/\bGo to Discover\b/);
  });

  it("9. Continue uses outline styling (no solid white fill)", () => {
    mount(true);
    act(() => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-people-photo-browse-required-add="true"]',
        )
        ?.click();
    });
    const btn = host.querySelector<HTMLButtonElement>(
      '[data-people-photo-browse-continue-discover="true"]',
    );
    expect(btn).toBeTruthy();
    expect(btn!.className).toContain("bg-transparent");
    expect(btn!.className).toContain("border");
    expect(btn!.className).not.toMatch(/(?:^|\s)bg-white(?:\s|$)/);
  });

  it("10. Continue remains after setup open; Add Another Image is not overlay title", () => {
    mount(true);
    act(() => {
      host
        .querySelector<HTMLButtonElement>(
          '[data-people-photo-browse-required-add="true"]',
        )
        ?.click();
    });
    const title = host.querySelector("#people-photo-browse-required-title");
    expect(title?.getAttribute("data-people-photo-browse-heading")).toBe(
      "add-another",
    );
    expect(title?.className).toContain("sr-only");
    expect(
      host.querySelector('[data-people-photo-browse-continue-discover="true"]'),
    ).toBeTruthy();
  });
});
