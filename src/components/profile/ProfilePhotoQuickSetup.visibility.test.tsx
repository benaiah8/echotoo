/**
 * @vitest-environment jsdom
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProfilePhotoQuickSetup from "./ProfilePhotoQuickSetup";
import { QUICK_SETUP_POST_SAVE_CONFIRM_MS } from "../../lib/profilePhotoQuickSetupPresentation";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE_ID = "61ed1cb3-ba77-4a2c-9fe0-e8b494501b59";
const USER_ID = "035c847b-0048-4fc7-9cef-0b504153cce4";
const PHOTO_A = `${USER_ID}/avatar/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
const PHOTO_B = `${USER_ID}/avatar/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
const PHOTO_C = `${USER_ID}/avatar/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp`;

vi.mock("../../hooks/useProfilePhotoAddPipeline", () => ({
  useProfilePhotoAddPipeline: () => ({
    busy: false,
    canAdd: true,
    mediaChooserOpen: false,
    mediaNativeBusy: false,
    cropOpen: false,
    cropImageSrc: null,
    closeMediaChooser: vi.fn(),
    setMediaChooserOpen: vi.fn(),
    openAddPhotos: vi.fn(() => true),
    captureCamera: vi.fn(),
    chooseLibrary: vi.fn(),
    cancelCrop: vi.fn(),
    confirmCrop: vi.fn(),
    acceptWebFiles: vi.fn(),
  }),
}));

vi.mock("../create/MediaAcquisitionSheet", () => ({
  default: () => null,
}));

vi.mock("./AvatarCropModal", () => ({
  default: () => null,
}));

function installMatchMedia(matches = false) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function markImgPaintReady(img: HTMLImageElement) {
  Object.defineProperty(img, "complete", { configurable: true, value: true });
  Object.defineProperty(img, "naturalWidth", {
    configurable: true,
    value: 640,
  });
  Object.defineProperty(img, "naturalHeight", {
    configurable: true,
    value: 800,
  });
}

describe("ProfilePhotoQuickSetup visibility after save", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    installMatchMedia(false);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    vi.useRealTimers();
  });

  function renderSetup(photos: string[]) {
    act(() => {
      root.render(
        createElement(ProfilePhotoQuickSetup, {
          profileId: PROFILE_ID,
          userId: USER_ID,
          photos,
          compact: true,
        }),
      );
    });
  }

  function fireWatchedImageLoad() {
    const img = host.querySelector<HTMLImageElement>(
      'img[data-quick-setup-confirm-watch="true"]',
    );
    expect(img).toBeTruthy();
    markImgPaintReady(img!);
    act(() => {
      img!.dispatchEvent(new Event("load"));
    });
  }

  /** Front card only — slot dots reuse the same aria-label wording. */
  function frontEmptySlot2() {
    return host.querySelector(
      '[role="button"][aria-label*="Empty photo slot 2"]',
    );
  }

  it("1. one successful save produces a visible image in the saved card", () => {
    renderSetup([]);
    renderSetup([PHOTO_A]);
    const imgs = Array.from(host.querySelectorAll("img"));
    expect(imgs.length).toBeGreaterThan(0);
    expect(
      imgs.some((img) => (img.getAttribute("src") || "").includes(PHOTO_A)),
    ).toBe(true);
    expect(
      host.querySelector('img[data-quick-setup-confirm-watch="true"]'),
    ).toBeTruthy();
    // Before load: still on the photo card, not the empty slot.
    expect(frontEmptySlot2()).toBeNull();
  });

  it("2–4. auto-advance waits for image load + confirm dwell, once only", () => {
    renderSetup([]);
    renderSetup([PHOTO_A]);

    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS + 2000);
    });
    // Timers alone must not advance without paint-ready.
    expect(frontEmptySlot2()).toBeNull();
    expect(
      host.querySelector('img[data-quick-setup-confirm-watch="true"]'),
    ).toBeTruthy();

    fireWatchedImageLoad();
    // Immediate after load: still confirming on the photo card.
    expect(frontEmptySlot2()).toBeNull();

    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS - 1);
    });
    expect(frontEmptySlot2()).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(frontEmptySlot2()).toBeTruthy();

    // Same-count rerender must not re-arm / re-advance.
    renderSetup([PHOTO_A]);
    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS + 2000);
    });
    expect(frontEmptySlot2()).toBeTruthy();
    expect(
      host.querySelector('img[data-quick-setup-confirm-watch="true"]'),
    ).toBeNull();
  });

  it("5. manual slot navigation remains functional after save", () => {
    renderSetup([]);
    renderSetup([PHOTO_A]);
    fireWatchedImageLoad();
    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS);
    });
    const photoTab = host.querySelector<HTMLButtonElement>(
      'button[role="tab"][aria-label*="Photo 1, primary"]',
    );
    expect(photoTab).toBeTruthy();
    act(() => {
      photoTab!.click();
    });
    expect(
      host.querySelector('[aria-label="Photo 1, primary"]'),
    ).toBeTruthy();
    const imgs = Array.from(host.querySelectorAll("img"));
    expect(
      imgs.some((img) => (img.getAttribute("src") || "").includes(PHOTO_A)),
    ).toBe(true);
  });

  it("6. duplicate profile photo props do not retrigger confirm watch", () => {
    renderSetup([]);
    renderSetup([PHOTO_A]);
    fireWatchedImageLoad();
    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS);
    });
    renderSetup([PHOTO_A]);
    renderSetup([PHOTO_A]);
    expect(
      host.querySelector('img[data-quick-setup-confirm-watch="true"]'),
    ).toBeNull();
  });

  it("7. failed image load does not advance to empty slot", () => {
    renderSetup([]);
    renderSetup([PHOTO_A]);
    const img = host.querySelector<HTMLImageElement>(
      'img[data-quick-setup-confirm-watch="true"]',
    );
    expect(img).toBeTruthy();
    act(() => {
      img!.dispatchEvent(new Event("error"));
    });
    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS + 2000);
    });
    expect(frontEmptySlot2()).toBeNull();
    expect(
      host.querySelector('img[data-quick-setup-confirm-watch="true"]'),
    ).toBeNull();
    expect(
      Array.from(host.querySelectorAll("img")).some((el) =>
        (el.getAttribute("src") || "").includes(PHOTO_A),
      ),
    ).toBe(true);
  });

  it("8. Add Another Image appears inside the empty card for 1–2 photos", () => {
    renderSetup([]);
    renderSetup([PHOTO_A]);
    fireWatchedImageLoad();
    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS);
    });
    const prompt = host.querySelector('[data-quick-setup-add-another="true"]');
    expect(prompt?.textContent).toBe("Add Another Image");
    expect(host.querySelector('[aria-label="Take photo"]')).toBeTruthy();
  });

  it("9. zero-photo and three-photo states remain correct", () => {
    renderSetup([]);
    expect(
      host.querySelector('[data-quick-setup-add-another="true"]'),
    ).toBeNull();
    expect(host.querySelector('[aria-label="Take photo"]')).toBeTruthy();

    renderSetup([PHOTO_A, PHOTO_B]);
    fireWatchedImageLoad();
    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS);
    });
    expect(
      host.querySelector('[data-quick-setup-add-another="true"]')?.textContent,
    ).toBe("Add Another Image");

    renderSetup([PHOTO_A, PHOTO_B, PHOTO_C]);
    fireWatchedImageLoad();
    act(() => {
      vi.advanceTimersByTime(QUICK_SETUP_POST_SAVE_CONFIRM_MS);
    });
    expect(
      host.querySelector('[data-quick-setup-add-another="true"]'),
    ).toBeNull();
    expect(
      host.querySelector('[aria-label*="Empty photo slot"]'),
    ).toBeNull();
  });

  it("Google and Echo do not occupy uploaded-photo slots", () => {
    const google =
      "https://lh3.googleusercontent.com/a/ACg8ocTestLetterAvatar=s96-c";
    renderSetup([google, "preset:owl_03", PHOTO_A]);
    const imgs = Array.from(host.querySelectorAll("img"));
    expect(
      imgs.every(
        (img) => !(img.getAttribute("src") || "").includes("googleusercontent"),
      ),
    ).toBe(true);
    expect(
      imgs.some((img) => (img.getAttribute("src") || "").includes(PHOTO_A)),
    ).toBe(true);
  });
});
