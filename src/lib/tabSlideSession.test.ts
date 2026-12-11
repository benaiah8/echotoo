import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetTabSlideSessionForTests,
  cancelTabSlideSession,
  clearTabSlideForAccountChange,
  commitTabSlide,
  consumeSlideRestoreY,
  getTabSlide,
  registerTabSlideCommitter,
  rememberTabScroll,
  requestMajorTabSlide,
} from "./tabSlideSession";

afterEach(() => {
  __resetTabSlideSessionForTests();
  vi.unstubAllGlobals();
});

describe("tab slide session", () => {
  it("keeps the route until the matching slide commits once", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    const started = requestMajorTabSlide({
      from: "home",
      to: "messages",
      path: "/messages",
    });
    expect(started.type).toBe("slide");
    expect(commit).not.toHaveBeenCalled();
    const id = getTabSlide()!.id;
    commitTabSlide(id);
    commitTabSlide(id);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith("/messages");
  });

  it("does not commit a replaced slide", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    requestMajorTabSlide({ from: "home", to: "people", path: "/people" });
    const first = getTabSlide()!.id;
    const next = requestMajorTabSlide({
      from: "home",
      to: "messages",
      path: "/messages",
    });
    expect(next.type).toBe("slide");
    commitTabSlide(first);
    expect(commit).not.toHaveBeenCalled();
    expect(getTabSlide()?.to).toBe("messages");
  });

  it("cancels back to the source with no route commit", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    rememberTabScroll("home", 240);
    requestMajorTabSlide({ from: "home", to: "people", path: "/people" });
    const back = requestMajorTabSlide({ from: "home", to: "home", path: "/app" });
    expect(back.type).toBe("cancel");
    expect(getTabSlide()).toBeNull();
    expect(commit).not.toHaveBeenCalled();
    expect(consumeSlideRestoreY()).toBe(240);
  });

  it("ignores a second tap on the destination already in flight", () => {
    requestMajorTabSlide({ from: "home", to: "profile", path: "/u/me" });
    const again = requestMajorTabSlide({
      from: "home",
      to: "profile",
      path: "/u/me",
    });
    expect(again.type).toBe("ignore");
    expect(getTabSlide()?.to).toBe("profile");
  });

  it("drops the previous account's slide and scroll", () => {
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    rememberTabScroll("people", 80);
    requestMajorTabSlide({ from: "home", to: "people", path: "/people" });
    const id = getTabSlide()!.id;
    clearTabSlideForAccountChange();
    commitTabSlide(id);
    expect(commit).not.toHaveBeenCalled();
    expect(getTabSlide()).toBeNull();
    expect(consumeSlideRestoreY()).toBe(0);
  });

  it("navigates immediately when the source is not a major tab", () => {
    const effect = requestMajorTabSlide({
      from: null,
      to: "people",
      path: "/people",
    });
    expect(effect).toEqual({ type: "navigate", path: "/people" });
    expect(getTabSlide()).toBeNull();
  });

  it("navigates immediately when reduced motion is set", () => {
    vi.stubGlobal("window", {
      matchMedia: (query: string) => ({ matches: query.includes("reduce") }),
    });
    const effect = requestMajorTabSlide({
      from: "messages",
      to: "home",
      path: "/app",
    });
    expect(effect).toEqual({ type: "navigate", path: "/app" });
    expect(getTabSlide()).toBeNull();
  });

  it("cancel leaves no slide for a later commit", () => {
    requestMajorTabSlide({ from: "profile", to: "home", path: "/" });
    const id = getTabSlide()!.id;
    cancelTabSlideSession();
    const commit = vi.fn();
    registerTabSlideCommitter(commit);
    commitTabSlide(id);
    expect(commit).not.toHaveBeenCalled();
  });
});
