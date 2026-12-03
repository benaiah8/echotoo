/**
 * Duo, Open Plan, and photo-prompt playback suspension.
 * Renders the overlay roots and drives their stores and swipe gestures.
 *
 * @vitest-environment jsdom
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOTTOM_DRAWER_CLOSE_UNMOUNT_MS } from "../../components/ui/BottomDrawer";
import { OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS } from "../../hooks/useOverlayContentSwipeDismiss";
import { evaluatePublishedListVideoVisibilityPolicy } from "./listVideoVisibilityPolicy";
import {
  __resetPublishedVideoObscuringOverlayForTests,
  isPublishedVideoObscuredByOverlay,
} from "./publishedVideoObscuringOverlay";

vi.mock("../../components/ui/BottomDrawer", () => ({
  BOTTOM_DRAWER_CLOSE_UNMOUNT_MS: 300,
  default: (props: {
    open?: boolean;
    children?: ReactNode;
    onOverlayPointerDownCapture?: (event: PointerEvent) => void;
  }) =>
    props.open
      ? createElement(
          "div",
          {
            "data-test-drawer": "true",
            onPointerDownCapture: props.onOverlayPointerDownCapture,
          },
          props.children,
        )
      : null,
}));

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() },
}));

vi.mock("../../api/services/pairUp", () => ({
  leavePairUp: vi.fn(),
  updatePairUpNote: vi.fn(),
  PAIR_UP_NOTE_MAX_LENGTH: 280,
}));

vi.mock("../../api/services/openPlans", () => ({
  cancelOpenPlan: vi.fn(),
  createOpenPlan: vi.fn(),
  getMyOpenPlansForSources: vi.fn(),
}));

vi.mock("../../components/profile/ProfilePhotoPromptOverlay", () => ({
  default: () => createElement("div", { "data-photo-prompt": "true" }),
}));

import PairUpActiveOverlay from "../../components/ui/PairUpActiveOverlay";
import OpenPlanActiveOverlay from "../../components/ui/OpenPlanActiveOverlay";
import PairUpPhotoPromptMount from "../../components/profile/PairUpPhotoPromptMount";
import {
  closePairUpManage,
  openPairUpManage,
} from "../pairUpActiveOverlayStore";
import {
  closeOpenPlanOverlay,
  openOpenPlanCreate,
} from "../openPlanActiveOverlayStore";
import {
  closePairUpPhotoPrompt,
  openPairUpPhotoPrompt,
} from "../pairUpPhotoPromptStore";

function playbackShouldOwnActive(visibilityOk: boolean): boolean {
  const policy = evaluatePublishedListVideoVisibilityPolicy({
    effectiveRatio: 1,
    dwellOk: true,
    visibilityOk,
    readyActiveVideo: true,
    userPaused: false,
    ownsPlayback: true,
    manualForce: false,
  });
  return policy.shouldOwnActive && !isPublishedVideoObscuredByOverlay();
}

function mount(node: ReactNode): { root: Root; host: HTMLDivElement } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(node);
  });
  return { root, host };
}

function swipeDismiss(drawer: Element): void {
  const down = new PointerEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    clientX: 12,
    clientY: 40,
    pointerId: 1,
    button: 0,
    pointerType: "touch",
  });
  act(() => {
    drawer.dispatchEvent(down);
  });
  act(() => {
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        clientX: 140,
        clientY: 40,
        pointerId: 1,
        button: 0,
        pointerType: "touch",
      }),
    );
    window.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        clientX: 140,
        clientY: 40,
        pointerId: 1,
        button: 0,
        pointerType: "touch",
      }),
    );
  });
}

describe("overlay playback suspension", () => {
  let mounted: Array<{ root: Root; host: HTMLDivElement }> = [];

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    __resetPublishedVideoObscuringOverlayForTests();
    closePairUpManage();
    closeOpenPlanOverlay();
    closePairUpPhotoPrompt();
    vi.useFakeTimers();
  });

  afterEach(() => {
    for (const entry of mounted) {
      act(() => {
        entry.root.unmount();
      });
      entry.host.remove();
    }
    mounted = [];
    closePairUpManage();
    closeOpenPlanOverlay();
    closePairUpPhotoPrompt();
    __resetPublishedVideoObscuringOverlayForTests();
    vi.useRealTimers();
  });

  it("pauses for Duo and restores after dismiss", () => {
    mounted.push(mount(createElement(PairUpActiveOverlay)));
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);

    act(() => {
      openPairUpManage("post-1");
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(playbackShouldOwnActive(true)).toBe(false);

    act(() => {
      closePairUpManage();
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
    expect(playbackShouldOwnActive(true)).toBe(true);
  });

  it("keeps Duo paused through the swipe-exit hold, then restores", () => {
    const view = mount(createElement(PairUpActiveOverlay));
    mounted.push(view);
    act(() => {
      openPairUpManage("post-1");
    });
    const drawer = view.host.querySelector("[data-test-drawer]");
    expect(drawer).not.toBeNull();
    swipeDismiss(drawer!);
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);

    act(() => {
      vi.advanceTimersByTime(OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS);
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);

    act(() => {
      vi.advanceTimersByTime(BOTTOM_DRAWER_CLOSE_UNMOUNT_MS);
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });

  it("pauses for Open Plan create and through its swipe-exit hold", () => {
    const view = mount(createElement(OpenPlanActiveOverlay));
    mounted.push(view);
    act(() => {
      openOpenPlanCreate("post-2");
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);

    const drawer = view.host.querySelector("[data-test-drawer]");
    expect(drawer).not.toBeNull();
    swipeDismiss(drawer!);
    act(() => {
      vi.advanceTimersByTime(OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS);
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(BOTTOM_DRAWER_CLOSE_UNMOUNT_MS);
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });

  it("keeps playback paused while another overlay remains or the tab is inactive", () => {
    mounted.push(
      mount(
        createElement(
          "div",
          null,
          createElement(PairUpActiveOverlay),
          createElement(OpenPlanActiveOverlay),
          createElement(PairUpPhotoPromptMount),
        ),
      ),
    );

    act(() => {
      openPairUpManage("post-1");
      openOpenPlanCreate("post-2");
      openPairUpPhotoPrompt({
        intentKey: "duo:post-1",
        profileId: "profile-1",
        userId: "user-1",
        photos: [],
        onContinue: () => {},
      });
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);

    act(() => {
      closePairUpManage();
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    expect(playbackShouldOwnActive(true)).toBe(false);

    act(() => {
      closeOpenPlanOverlay();
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);

    act(() => {
      closePairUpPhotoPrompt();
    });
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
    expect(playbackShouldOwnActive(true)).toBe(true);
    expect(playbackShouldOwnActive(false)).toBe(false);
  });

  it("releases the photo-prompt claim on unmount", () => {
    const view = mount(createElement(PairUpPhotoPromptMount));
    act(() => {
      openPairUpPhotoPrompt({
        intentKey: "duo:post-1",
        profileId: "profile-1",
        userId: "user-1",
        photos: [],
        onContinue: () => {},
      });
    });
    expect(view.host.querySelector("[data-photo-prompt]")).not.toBeNull();
    expect(isPublishedVideoObscuredByOverlay()).toBe(true);
    act(() => {
      view.root.unmount();
    });
    view.host.remove();
    expect(isPublishedVideoObscuredByOverlay()).toBe(false);
  });
});
