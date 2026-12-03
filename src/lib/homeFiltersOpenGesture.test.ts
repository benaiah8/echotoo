/**
 * F4: Home Filters opening-gesture ownership — event-sequence contracts.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  __resetHomeFiltersOpenGestureForTests,
  clearHomeFiltersOpenGesture,
  consumeHomeFiltersOpenGestureClick,
  hasHomeFiltersOpenGesture,
  markHomeFiltersOpenGesture,
  noteHomeFiltersBackdropPointerDown,
} from "./homeFiltersOpenGesture";
import { shouldIgnoreClickAfterHomeFilterPointer } from "./homeFilterFirstTap";
import { HOME_FILTER_CLICK_DEDUPE_MS } from "./homeFilterFirstTap";

afterEach(() => {
  __resetHomeFiltersOpenGestureForTests();
});

describe("homeFiltersOpenGesture (F4)", () => {
  it("1. mouse click path: pointer-up opens once; compatibility click is consumed", () => {
    expect(hasHomeFiltersOpenGesture()).toBe(false);
    markHomeFiltersOpenGesture();
    expect(hasHomeFiltersOpenGesture()).toBe(true);
    // Synthetic click (any delay) belonging to the opening gesture.
    expect(consumeHomeFiltersOpenGestureClick()).toBe(true);
    expect(hasHomeFiltersOpenGesture()).toBe(false);
    // A second click is a new interaction — not consumed.
    expect(consumeHomeFiltersOpenGestureClick()).toBe(false);
  });

  it("2. delayed compatibility click (>500ms) is still owned by the open gesture", () => {
    const pointerUpAt = 1000;
    markHomeFiltersOpenGesture();
    const delayedClickAt = pointerUpAt + HOME_FILTER_CLICK_DEDUPE_MS + 250;
    // Time-window dedupe alone would allow this click through.
    expect(
      shouldIgnoreClickAfterHomeFilterPointer(delayedClickAt, pointerUpAt)
    ).toBe(false);
    // Gesture ownership still suppresses it.
    expect(consumeHomeFiltersOpenGestureClick()).toBe(true);
  });

  it("3. retargeted backdrop click from opening gesture does not dismiss", () => {
    markHomeFiltersOpenGesture();
    // No backdrop pointerdown — only a retargeted compatibility click.
    expect(consumeHomeFiltersOpenGestureClick()).toBe(true);
    expect(hasHomeFiltersOpenGesture()).toBe(false);
  });

  it("4. separate backdrop pointerdown clears ownership so dismiss can proceed", () => {
    markHomeFiltersOpenGesture();
    noteHomeFiltersBackdropPointerDown();
    expect(hasHomeFiltersOpenGesture()).toBe(false);
    expect(consumeHomeFiltersOpenGestureClick()).toBe(false);
  });

  it("5. closing via Filters control clears ownership (no stuck suppress)", () => {
    markHomeFiltersOpenGesture();
    clearHomeFiltersOpenGesture();
    expect(consumeHomeFiltersOpenGestureClick()).toBe(false);
  });

  it("6. keyboard/AT open leaves no open gesture (click must not be swallowed)", () => {
    // No markHomeFiltersOpenGesture — keyboard path.
    expect(hasHomeFiltersOpenGesture()).toBe(false);
    expect(consumeHomeFiltersOpenGestureClick()).toBe(false);
  });

  it("7. reopen arms a fresh gesture id after prior consume", () => {
    const first = markHomeFiltersOpenGesture();
    expect(consumeHomeFiltersOpenGestureClick()).toBe(true);
    const second = markHomeFiltersOpenGesture();
    expect(second).toBeGreaterThan(first);
    expect(hasHomeFiltersOpenGesture()).toBe(true);
  });
});
