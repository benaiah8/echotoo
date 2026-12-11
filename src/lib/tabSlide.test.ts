import { describe, expect, it } from "vitest";
import {
  adjacentMajorTab,
  beginTabSlide,
  cancelTabSlide,
  completeTabSlide,
  interactiveTab,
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
    expect(adjacentMajorTab("people", "forward")).toBe("messages");
    expect(adjacentMajorTab("home", "forward")).not.toBe("messages");
  });

  it("ignores a slide to the tab that is already committed", () => {
    expect(beginTabSlide(settledTabSlide("people"), "people").phase).toBe(
      "settled",
    );
    expect(tabSlideDirection("notifications", "home")).toBe("none");
  });
});
