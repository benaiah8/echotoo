import { describe, expect, it } from "vitest";
import {
  beginTabSlide,
  cancelTabSlide,
  clearTabSlideIfCurrent,
  completeTabSlide,
  interactiveTab,
  markTabSlideCommitting,
  presentedTabs,
  reduceTabSlideRequest,
  settledTabSlide,
  tabSlideDirection,
  tabSlideOffsetPercent,
  type TabSlideSession,
} from "./tabSlide";

const emptySession = (): TabSlideSession => ({ slide: null, seq: 0, scrollY: {} });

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
    expect(
      tabSlideOffsetPercent("profile", { from: "profile", to: "people" }, true),
    ).toBe(100);
    expect(
      tabSlideOffsetPercent("people", { from: "profile", to: "people" }, false),
    ).toBe(-100);
  });

  it("does not change the committed tab when a slide is cancelled", () => {
    const started = beginTabSlide(settledTabSlide("home"), "people");
    expect(cancelTabSlide(started)).toEqual({
      phase: "settled",
      committed: "home",
    });
    expect(completeTabSlide(settledTabSlide("home")).commit).toBeNull();
  });

  it("slides Home to Messages without a People step", () => {
    const started = reduceTabSlideRequest(emptySession(), {
      from: "home",
      to: "messages",
      path: "/messages",
      reduceMotion: false,
    });
    expect(started.effect.type).toBe("slide");
    expect(started.session.slide).toMatchObject({ from: "home", to: "messages" });
    expect(tabSlideOffsetPercent("home", started.session.slide!, true)).toBe(-100);
    expect(tabSlideOffsetPercent("messages", started.session.slide!, true)).toBe(0);
    expect(tabSlideOffsetPercent("messages", started.session.slide!, false)).toBe(100);
  });

  it("replaces an in-flight slide and ignores a stale commit", () => {
    const first = reduceTabSlideRequest(emptySession(), {
      from: "home",
      to: "people",
      path: "/people",
      reduceMotion: false,
    });
    const second = reduceTabSlideRequest(first.session, {
      from: "home",
      to: "messages",
      path: "/messages",
      reduceMotion: false,
    });
    expect(second.session.slide).toMatchObject({ from: "home", to: "messages" });
    const committing = markTabSlideCommitting(second.session, second.session.slide!.id);
    expect(committing.slide?.committing).toBe(true);
    expect(markTabSlideCommitting(committing, first.session.slide!.id)).toBe(committing);
    expect(clearTabSlideIfCurrent(second.session, first.session.slide!.id).slide).not.toBeNull();
  });

  it("cancels back to the source without a route effect", () => {
    const started = reduceTabSlideRequest(emptySession(), {
      from: "home",
      to: "people",
      path: "/people",
      reduceMotion: false,
    });
    const back = reduceTabSlideRequest(started.session, {
      from: "home",
      to: "home",
      path: "/",
      reduceMotion: false,
    });
    expect(back.effect.type).toBe("cancel");
    expect(back.session.slide).toBeNull();
  });

  it("navigates immediately when motion is reduced", () => {
    const result = reduceTabSlideRequest(emptySession(), {
      from: "people",
      to: "home",
      path: "/app",
      reduceMotion: true,
    });
    expect(result.effect).toEqual({ type: "navigate", path: "/app" });
    expect(result.session.slide).toBeNull();
  });

  it("ignores a slide to the tab that is already committed", () => {
    expect(beginTabSlide(settledTabSlide("people"), "people").phase).toBe(
      "settled",
    );
    expect(tabSlideDirection("notifications", "home")).toBe("none");
  });
});
