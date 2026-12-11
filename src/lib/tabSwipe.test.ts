import { describe, expect, it } from "vitest";
import {
  tabSwipeShouldClaim,
  tabSwipeShouldComplete,
  tabSwipeShouldYieldToScroll,
  tabSwipeTranslateX,
} from "./tabSwipe";

describe("tab swipe", () => {
  it("yields to a vertical move and claims a horizontal one", () => {
    expect(tabSwipeShouldYieldToScroll(4, 20)).toBe(true);
    expect(tabSwipeShouldClaim(4, 20)).toBe(false);
    expect(tabSwipeShouldClaim(24, 6)).toBe(true);
    expect(tabSwipeShouldClaim(8, 0)).toBe(false);
  });

  it("completes past the distance or on a flick", () => {
    expect(tabSwipeShouldComplete(0.1, 0)).toBe(false);
    expect(tabSwipeShouldComplete(0.3, 0)).toBe(true);
    expect(tabSwipeShouldComplete(0.08, 0.6)).toBe(true);
  });

  it("moves the source and the incoming pane together", () => {
    expect(tabSwipeTranslateX("source", 1, 0.5, 200)).toBe(-100);
    expect(tabSwipeTranslateX("incoming", 1, 0.5, 200)).toBe(100);
    expect(tabSwipeTranslateX("incoming", 1, 1, 200)).toBe(0);
    expect(tabSwipeTranslateX("source", -1, 1, 200)).toBe(200);
    expect(tabSwipeTranslateX("incoming", -1, 0, 200)).toBe(-200);
  });
});
