import { describe, expect, it } from "vitest";
import {
  PEOPLE_DISCOVER_EVENTS_SCROLL_KEY,
  PEOPLE_OPEN_PLANS_SCROLL_KEY,
  clearPeopleFeedScroll,
  readPeopleFeedScroll,
  rememberPeopleFeedScroll,
  restorePeopleFeedScroll,
  tryPeopleFeedScrollRestore,
} from "./peopleFeedScrollMemory";

function box(height: number, scrollTop = 0, scrollHeight = height + scrollTop): HTMLElement {
  return { clientHeight: height, scrollHeight, scrollTop } as HTMLElement;
}

describe("people feed scroll memory", () => {
  it("keeps Events and Plans offsets independent", () => {
    clearPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY);
    clearPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY);
    rememberPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, box(400, 180));
    rememberPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY, box(400, 640));
    expect(readPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY)).toBe(180);
    expect(readPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY)).toBe(640);
  });

  it("does not record a hidden list and does not restore before layout", () => {
    clearPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY);
    rememberPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, box(400, 220));
    rememberPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, box(0, 0));
    expect(readPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY)).toBe(220);
    const hidden = box(0, 0, 0);
    expect(restorePeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, hidden)).toBe(false);
    expect(hidden.scrollTop).toBe(0);
    const short = box(400, 0, 400);
    expect(restorePeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, short)).toBe(false);
    expect(short.scrollTop).toBe(0);
    expect(readPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY)).toBe(220);
    const visible = box(500, 0, 900);
    expect(restorePeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, visible)).toBe(true);
    expect(visible.scrollTop).toBe(220);
  });

  it("clears one feed without touching the other", () => {
    rememberPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, box(100, 10));
    rememberPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY, box(100, 20));
    clearPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY);
    expect(readPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY)).toBeUndefined();
    expect(readPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY)).toBe(20);
    clearPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY);
  });

  it("Phase 3E: tryPeopleFeedScrollRestore skips when not hidden/pending", () => {
    clearPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY);
    rememberPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, box(400, 180));
    const root = box(400, 240, 900);
    const skipped = tryPeopleFeedScrollRestore({
      key: PEOPLE_DISCOVER_EVENTS_SCROLL_KEY,
      root,
      hidden: false,
      pending: false,
      hasMore: true,
    });
    expect(skipped.didAttempt).toBe(false);
    expect(root.scrollTop).toBe(240);

    const restored = tryPeopleFeedScrollRestore({
      key: PEOPLE_DISCOVER_EVENTS_SCROLL_KEY,
      root,
      hidden: true,
      pending: false,
      hasMore: true,
    });
    expect(restored.didAttempt).toBe(true);
    expect(restored.restored).toBe(true);
    expect(root.scrollTop).toBe(180);
    expect(restored.pending).toBe(false);
  });

  it("Phase 3E: pending retry stays while short and hasMore", () => {
    clearPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY);
    rememberPeopleFeedScroll(PEOPLE_DISCOVER_EVENTS_SCROLL_KEY, box(400, 500));
    const short = box(400, 0, 400);
    const next = tryPeopleFeedScrollRestore({
      key: PEOPLE_DISCOVER_EVENTS_SCROLL_KEY,
      root: short,
      hidden: false,
      pending: true,
      hasMore: true,
    });
    expect(next.didAttempt).toBe(true);
    expect(next.restored).toBe(false);
    expect(next.pending).toBe(true);
    expect(short.scrollTop).toBe(0);
  });
});
