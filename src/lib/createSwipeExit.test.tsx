/** @vitest-environment jsdom */
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it } from "vitest";
import {
  attachTabHostPointerListeners,
  createTabHostPointerSession,
} from "./tabHostPointers";
import { planTabGestureCommit } from "./tabSlide";
import {
  __resetTabSlideSessionForTests,
  cancelTabGesture,
  clearTabSlideForAccountChange,
  getTabSlide,
} from "./tabSlideSession";

afterEach(() => {
  __resetTabSlideSessionForTests();
  document.body.innerHTML = "";
});

function pointer(type: string, x: number, y = 40): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    button: 0,
    isPrimary: true,
  });
}

describe("committed Create swipe exit", () => {
  it("does not deliver a portaled composer event through a React parent listener", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const reactHits: string[] = [];
    const nativeHits: string[] = [];
    let root: Root | null = null;
    function Composer({ slot }: { slot: HTMLElement | null }) {
      if (!slot) return null;
      return createPortal(<button type="button">composer</button>, slot);
    }
    function Harness() {
      const [slot, setSlot] = useState<HTMLElement | null>(null);
      useEffect(() => {
        setSlot(document.querySelector<HTMLElement>("[data-slot]"));
      }, []);
      return (
        <>
          <div data-host onPointerDown={() => reactHits.push("react")}>
            <div data-slot />
          </div>
          <Composer slot={slot} />
        </>
      );
    }
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    await act(async () => {
      root = createRoot(mount);
      root.render(<Harness />);
    });
    const host = document.querySelector("[data-host]");
    const button = document.querySelector("button");
    expect(host).toBeInstanceOf(HTMLElement);
    expect(button).toBeInstanceOf(HTMLButtonElement);
    host!.addEventListener("pointerdown", () => nativeHits.push("native"));
    button!.dispatchEvent(pointer("pointerdown", 180));
    expect(reactHits).toEqual([]);
    expect(nativeHits).toEqual(["native"]);
    await act(async () => {
      root?.unmount();
    });
  });

  it("starts a leave toward People or Messages from a covered Create composer", () => {
    const host = document.createElement("div");
    const surface = document.createElement("div");
    host.appendChild(surface);
    document.body.appendChild(host);
    Object.defineProperty(host, "clientWidth", { value: 400 });
    const releases: boolean[] = [];
    const session = createTabHostPointerSession({
      getActiveTab: () => "create",
      isCovered: () => true,
      getUserId: () => "user-1",
      measureWidth: () => 400,
      pathFor: (tab) => `/${tab}`,
      onRelease: (_id, complete) => releases.push(complete),
    });
    const stop = attachTabHostPointerListeners(host, session);

    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 216));
    expect(getTabSlide()).toMatchObject({
      from: "create",
      to: "people",
      path: "/people",
      phase: "drag",
    });
    surface.dispatchEvent(pointer("pointerup", 216));
    expect(releases).toEqual([false]);
    const cancelled = getTabSlide();
    expect(cancelled?.phase).toBe("drag");
    if (cancelled) cancelTabGesture(cancelled.id);
    expect(getTabSlide()).toBeNull();
    releases.length = 0;
    surface.dispatchEvent(pointer("pointerdown", 200));
    surface.dispatchEvent(pointer("pointermove", 40));
    surface.dispatchEvent(pointer("pointerup", 40));
    const slide = getTabSlide();
    expect(slide).toMatchObject({
      from: "create",
      to: "messages",
      path: "/messages",
    });
    expect(releases).toEqual([true]);
    expect(
      planTabGestureCommit({
        phase: "commit",
        from: "create",
        to: "messages",
        path: "/messages",
        currentTab: "create",
      }),
    ).toEqual({ kind: "request-leave", path: "/messages" });

    stop();
  });

  it("ignores a caption field and a pointer dropped by an account change", () => {
    const host = document.createElement("div");
    const caption = document.createElement("textarea");
    host.appendChild(caption);
    document.body.appendChild(host);
    const session = createTabHostPointerSession({
      getActiveTab: () => "create",
      isCovered: () => true,
      getUserId: () => "user-1",
      measureWidth: () => 400,
      pathFor: (tab) => `/${tab}`,
      onRelease: () => {
        throw new Error("caption swipe must not release a tab gesture");
      },
    });
    const stop = attachTabHostPointerListeners(host, session);
    caption.dispatchEvent(pointer("pointerdown", 200));
    caption.dispatchEvent(pointer("pointermove", 40));
    expect(getTabSlide()).toBeNull();

    const surface = document.createElement("div");
    host.appendChild(surface);
    surface.dispatchEvent(pointer("pointerdown", 200));
    clearTabSlideForAccountChange();
    session.cancel();
    surface.dispatchEvent(pointer("pointermove", 40));
    expect(getTabSlide()).toBeNull();
    stop();
  });
});
