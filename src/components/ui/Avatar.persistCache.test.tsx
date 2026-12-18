/**
 * @vitest-environment jsdom
 */
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Avatar from "./Avatar";
import { clearCachedAvatar, getCachedAvatar, setCachedAvatar } from "../../lib/avatarCache";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const FACE_A = `${USER_A}/avatar/aaa.webp`;
const FACE_B = `${USER_B}/avatar/bbb.webp`;

describe("Avatar persistUrlToCache — cross-account poison", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    clearCachedAvatar(USER_A);
    clearCachedAvatar(USER_B);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it("delayed onLoad with persistUrlToCache=false does not write A's URL under B", () => {
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_A,
          userId: USER_B,
          persistUrlToCache: false,
          size: 34,
        }),
      );
    });
    const img = host.querySelector("img");
    expect(img).toBeTruthy();
    act(() => {
      img!.dispatchEvent(new Event("load"));
    });
    expect(getCachedAvatar(USER_B)).toBeNull();
  });

  it("prop effect with persistUrlToCache=false does not poison B's cache", () => {
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_A,
          userId: USER_B,
          persistUrlToCache: false,
          size: 34,
        }),
      );
    });
    expect(getCachedAvatar(USER_B)).toBeNull();
  });

  it("default persistUrlToCache still caches for feed-style callers", () => {
    act(() => {
      root.render(
        createElement(Avatar, {
          url: FACE_B,
          userId: USER_B,
          size: 34,
        }),
      );
    });
    expect(getCachedAvatar(USER_B)).toBe(FACE_B);
  });

  it("B's verified cached face can still display via resolve (lookup only)", () => {
    setCachedAvatar(USER_B, FACE_B);
    act(() => {
      root.render(
        createElement(Avatar, {
          url: null,
          userId: USER_B,
          persistUrlToCache: false,
          size: 34,
        }),
      );
    });
    const img = host.querySelector("img");
    expect(img?.getAttribute("src")).toBeTruthy();
    expect(getCachedAvatar(USER_B)).toBe(FACE_B);
  });
});
