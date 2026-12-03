/**
 * P10a: Discover appearance focus helpers (Events list mid-line parity).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PEOPLE_DISCOVER_FOCUS_VIEWPORT_FRACTION,
  resolvePeopleFeedFocusId,
  shouldUpdatePeopleFeedFocusId,
} from "./peopleDiscoverAppearanceFocus";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

function makeRoot(opts: {
  clientHeight: number;
  scrollTop: number;
  paddingBottom?: number;
  rows: Array<{ id: string; top: number; height: number }>;
}): HTMLElement {
  const root = {
    clientHeight: opts.clientHeight,
    scrollTop: opts.scrollTop,
    style: {},
    querySelectorAll(selector: string) {
      if (
        selector !== "[data-people-discover-appearance]" &&
        selector !== "[data-people-feed-opportunity]"
      ) {
        return [] as unknown as NodeListOf<HTMLElement>;
      }
      if (
        selector === "[data-people-feed-opportunity]" &&
        opts.rows.some((r) => r.id.startsWith("app-"))
      ) {
        // Prefer appearances when present — empty opportunity list.
        return [] as unknown as NodeListOf<HTMLElement>;
      }
      const nodes = opts.rows.map((row) => {
        const el = {
          offsetTop: row.top,
          offsetHeight: row.height,
          dataset: {
            peopleDiscoverAppearance: row.id.startsWith("app-")
              ? row.id
              : undefined,
            peopleFeedOpportunity: row.id.startsWith("opp-")
              ? row.id
              : undefined,
          },
        };
        return el as unknown as HTMLElement;
      });
      return nodes as unknown as NodeListOf<HTMLElement>;
    },
  } as unknown as HTMLElement;
  return root;
}

describe("P10a peopleDiscoverAppearanceFocus", () => {
  it("1. uses the Events-list 35% focus line", () => {
    expect(PEOPLE_DISCOVER_FOCUS_VIEWPORT_FRACTION).toBe(0.35);
  });

  it("2. resolves the appearance under the focus line", () => {
    const original = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (() =>
      ({ paddingBottom: "0px" }) as CSSStyleDeclaration) as typeof getComputedStyle;
    try {
      const root = makeRoot({
        clientHeight: 1000,
        scrollTop: 0,
        rows: [
          { id: "app-a", top: 0, height: 400 },
          { id: "app-b", top: 400, height: 400 },
          { id: "app-c", top: 800, height: 400 },
        ],
      });
      // mid = 0 + 1000*0.35 = 350 → app-a
      expect(
        resolvePeopleFeedFocusId({ root, previousFocus: null })
      ).toBe("app-a");
    } finally {
      globalThis.getComputedStyle = original;
    }
  });

  it("3. transfers focus to the next row when the mid-line advances", () => {
    const original = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (() =>
      ({ paddingBottom: "0px" }) as CSSStyleDeclaration) as typeof getComputedStyle;
    try {
      const root = makeRoot({
        clientHeight: 1000,
        scrollTop: 500,
        rows: [
          { id: "app-a", top: 0, height: 400 },
          { id: "app-b", top: 400, height: 400 },
          { id: "app-c", top: 800, height: 400 },
        ],
      });
      // mid = 500 + 350 = 850 → app-c
      expect(
        resolvePeopleFeedFocusId({ root, previousFocus: "app-a" })
      ).toBe("app-c");
    } finally {
      globalThis.getComputedStyle = original;
    }
  });

  it("4. scrolling backward can restore an earlier focus id", () => {
    const original = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (() =>
      ({ paddingBottom: "0px" }) as CSSStyleDeclaration) as typeof getComputedStyle;
    try {
      const root = makeRoot({
        clientHeight: 1000,
        scrollTop: 0,
        rows: [
          { id: "app-a", top: 0, height: 400 },
          { id: "app-b", top: 400, height: 400 },
        ],
      });
      expect(
        resolvePeopleFeedFocusId({ root, previousFocus: "app-b" })
      ).toBe("app-a");
    } finally {
      globalThis.getComputedStyle = original;
    }
  });

  it("5. same identity does not request a state update", () => {
    expect(shouldUpdatePeopleFeedFocusId("app-a", "app-a")).toBe(false);
    expect(shouldUpdatePeopleFeedFocusId("app-a", null)).toBe(false);
    expect(shouldUpdatePeopleFeedFocusId("app-a", "app-b")).toBe(true);
  });

  it("6. Combined/Today wire focus without seen-history or media edits", () => {
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
    const media = read("components/people/PeopleCandidateMedia.tsx");
    const hook = read("hooks/usePeopleDiscoverAppearanceFocus.ts");
    expect(combined).toContain("usePeopleDiscoverAppearanceFocus");
    expect(combined).toContain("isFocused={appearance.appearanceKey === focusedAppearanceKey}");
    expect(today).toContain("usePeopleDiscoverAppearanceFocus");
    expect(today).toContain("isFocused={appearance.appearanceKey === focusedAppearanceKey}");
    expect(hook).toContain("Never records seen-history");
    expect(hook).not.toContain("onRowVisible");
    expect(hook).not.toContain("markSeen");
    expect(combined).not.toContain("handleFeedRowVisible");
    expect(today).not.toContain("handleFeedRowVisible");
    expect(media).not.toContain("usePeopleDiscoverAppearanceFocus");
  });

  it("7. Plans cards stay isCurrent false; FeedList still owns filtered Events focus", () => {
    const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
    const today = read("pages/people/PeopleDiscoverTodayBody.tsx");
    const list = read("components/people/PeopleFeedList.tsx");
    expect(combined).toMatch(/PeopleOpenPlanFeedCard[\s\S]*?isCurrent=\{false\}/);
    expect(today).toMatch(/PeopleOpenPlanFeedCard[\s\S]*?isCurrent=\{false\}/);
    expect(list).toContain("resolvePeopleFeedFocusId");
    expect(list).toContain("onFocusedIdChange");
    expect(list).toContain("onRowVisible");
  });

  it("8. PersonRow still maps isFocused → isCurrent; Duo path untouched", () => {
    const row = read("components/people/PeopleDiscoverPersonRow.tsx");
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    expect(row).toContain("isCurrent={isFocused}");
    expect(overlay).toContain("isFocused={isFocused}");
    expect(overlay).toContain("focusedId={focusedDiscoverAppearanceKey}");
  });
});
