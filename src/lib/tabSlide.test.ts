import { describe, expect, it } from "vitest";
import {
  adjacentMajorTab,
  beginTabSlide,
  cancelTabSlide,
  completeTabSlide,
  interactiveTab,
  isMajorPaneShown,
  planTabGestureCommit,
  presentedTabs,
  settledTabSlide,
  tabSlideDirection,
} from "./tabSlide";

describe("tab slide", () => {
  it("shows one surface while settled", () => {
    const state = settledTabSlide("home");
    expect(presentedTabs(state)).toEqual(["home"]);
    expect(interactiveTab(state)).toBe("home");
  });

  it("shows both surfaces during a slide and keeps the old route interactive", () => {
    const state = beginTabSlide(settledTabSlide("home"), "messages");
    expect(state.phase).toBe("transition");
    expect(presentedTabs(state)).toEqual(["home", "messages"]);
    expect(interactiveTab(state)).toBe("home");
    expect(tabSlideDirection("home", "messages")).toBe("forward");
  });

  it("commits once when the slide completes", () => {
    const started = beginTabSlide(settledTabSlide("profile"), "people");
    const done = completeTabSlide(started);
    expect(done.commit).toBe("people");
    expect(done.state).toEqual({ phase: "settled", committed: "people" });
    expect(tabSlideDirection("profile", "people")).toBe("back");
  });

  it("does not change the committed tab when a slide is cancelled", () => {
    const started = beginTabSlide(settledTabSlide("home"), "people");
    expect(cancelTabSlide(started)).toEqual({
      phase: "settled",
      committed: "home",
    });
    expect(completeTabSlide(settledTabSlide("home")).commit).toBeNull();
  });

  it("exposes only the adjacent tab in each direction", () => {
    expect(adjacentMajorTab("home", "forward")).toBe("people");
    expect(adjacentMajorTab("home", "back")).toBeNull();
    expect(adjacentMajorTab("people", "back")).toBe("home");
    expect(adjacentMajorTab("profile", "forward")).toBeNull();
    expect(adjacentMajorTab("people", "forward")).toBe("create");
    expect(adjacentMajorTab("create", "forward")).toBe("messages");
    expect(adjacentMajorTab("create", "back")).toBe("people");
    expect(adjacentMajorTab("messages", "back")).toBe("create");
    expect(adjacentMajorTab("home", "forward")).not.toBe("messages");
    expect(adjacentMajorTab("people", "forward")).not.toBe("messages");
  });

  it("sends a completed Create swipe through the entry gate and a leave through the dialog", () => {
    expect(
      planTabGestureCommit({
        phase: "commit",
        from: "people",
        to: "create",
        path: "/create",
        currentTab: "people",
      }),
    ).toEqual({ kind: "enter-create" });
    expect(
      planTabGestureCommit({
        phase: "commit",
        from: "create",
        to: "messages",
        path: "/messages",
        currentTab: "create",
      }),
    ).toEqual({ kind: "request-leave", path: "/messages" });
    expect(
      planTabGestureCommit({
        phase: "commit",
        from: "home",
        to: "people",
        path: "/people",
        currentTab: "people",
      }),
    ).toEqual({ kind: "ignore" });
    expect(
      planTabGestureCommit({
        phase: "drag",
        from: "people",
        to: "create",
        path: "/create",
        currentTab: "people",
      }),
    ).toEqual({ kind: "ignore" });
  });

  it("shows the neighbor while a covered Create swipe is in progress", () => {
    const leaving = { from: "create" as const, to: "people" as const };
    expect(
      isMajorPaneShown({
        tab: "people",
        activeTab: "create",
        covered: true,
        gesture: leaving,
      }),
    ).toBe(true);
    expect(
      isMajorPaneShown({
        tab: "messages",
        activeTab: "create",
        covered: true,
        gesture: leaving,
      }),
    ).toBe(false);
    expect(
      isMajorPaneShown({
        tab: "home",
        activeTab: "create",
        covered: true,
        gesture: null,
      }),
    ).toBe(false);
    expect(
      isMajorPaneShown({
        tab: "create",
        activeTab: "create",
        covered: true,
        gesture: null,
      }),
    ).toBe(true);
  });

  it("ignores a slide to the tab that is already committed", () => {
    expect(beginTabSlide(settledTabSlide("people"), "people").phase).toBe(
      "settled",
    );
    expect(tabSlideDirection("notifications", "home")).toBe("none");
  });
});
