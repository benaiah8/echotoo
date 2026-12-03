/**
 * @vitest-environment jsdom
 *
 * Phase 3B.3B — ProgressiveFeed presentation isolation + Feed-scoped rail visibility.
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HomeFeedHostVisibleProvider,
  useHomeFeedHostVisible,
} from "./homeFeedHostVisible";

function actFlush(fn: () => void) {
  React.act(fn);
}

describe("Phase 3B.3B presentation isolation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    // @ts-expect-error react act env flag
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    actFlush(() => {
      root.unmount();
    });
    container.remove();
  });

  it("1. visibility-only parent updates do not rebuild memoized item presentation", () => {
    const renderItemCalls = { n: 0 };
    type Row = { id: string; label: string };

    function MiniFeed({
      items,
      isVisible,
      renderItem,
    }: {
      items: Row[];
      isVisible: boolean;
      renderItem: (item: Row, index: number) => React.ReactNode;
    }) {
      const presented = useMemo(
        () => (
          <div data-testid="rows">
            {items.map((item, index) => (
              <div key={item.id} data-row={item.id}>
                {renderItem(item, index)}
              </div>
            ))}
          </div>
        ),
        [items, renderItem]
      );
      return (
        <div>
          <span data-testid="vis">{isVisible ? "1" : "0"}</span>
          {presented}
          {isVisible ? <div data-testid="footer">footer</div> : null}
        </div>
      );
    }

    function Harness() {
      const [visible, setVisible] = useState(true);
      const [items, setItems] = useState<Row[]>([
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ]);
      const renderItem = useCallback((item: Row) => {
        renderItemCalls.n += 1;
        return <span data-label={item.id}>{item.label}</span>;
      }, []);

      return (
        <div>
          <button
            type="button"
            data-testid="hide"
            onClick={() => setVisible(false)}
          >
            hide
          </button>
          <button
            type="button"
            data-testid="show"
            onClick={() => setVisible(true)}
          >
            show
          </button>
          <button
            type="button"
            data-testid="append"
            onClick={() =>
              setItems((prev) => [...prev, { id: "c", label: "C" }])
            }
          >
            append
          </button>
          <MiniFeed items={items} isVisible={visible} renderItem={renderItem} />
        </div>
      );
    }

    actFlush(() => {
      root.render(<Harness />);
    });
    const afterMount = renderItemCalls.n;
    expect(afterMount).toBe(2);
    expect(container.querySelector('[data-testid="footer"]')).toBeTruthy();

    actFlush(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="hide"]')!.click();
    });
    expect(renderItemCalls.n).toBe(afterMount);
    expect(container.querySelector('[data-testid="vis"]')!.textContent).toBe(
      "0"
    );
    expect(container.querySelector('[data-testid="footer"]')).toBeNull();

    actFlush(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="show"]')!.click();
    });
    expect(renderItemCalls.n).toBe(afterMount);

    actFlush(() => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="append"]')!
        .click();
    });
    expect(renderItemCalls.n).toBe(afterMount + 3);
    expect(container.querySelector('[data-row="c"]')).toBeTruthy();
  });

  it("2. Feed-scoped host visibility reaches rails without prop identity churn", () => {
    const loads: boolean[] = [];

    function RailProbe() {
      const feedVisible = useHomeFeedHostVisible();
      const effective = feedVisible !== null ? feedVisible : true;
      const effectiveRef = useRef(effective);
      effectiveRef.current = effective;

      useEffect(() => {
        if (!effective) return;
        loads.push(true);
      }, [effective]);

      return (
        <span data-testid="rail-vis">{effective ? "on" : "off"}</span>
      );
    }

    function StableRow() {
      // Simulates memoized Post presentation that omits isVisible from renderItem
      return (
        <div data-testid="stable-row">
          <RailProbe />
        </div>
      );
    }

    function Host() {
      const [visible, setVisible] = useState(true);
      const row = useMemo(() => <StableRow />, []);
      return (
        <HomeFeedHostVisibleProvider visible={visible}>
          <button
            type="button"
            data-testid="toggle"
            onClick={() => setVisible((v) => !v)}
          >
            toggle
          </button>
          {row}
        </HomeFeedHostVisibleProvider>
      );
    }

    actFlush(() => {
      root.render(<Host />);
    });
    expect(container.querySelector('[data-testid="rail-vis"]')!.textContent).toBe(
      "on"
    );
    expect(loads.length).toBe(1);

    actFlush(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="toggle"]')!.click();
    });
    expect(container.querySelector('[data-testid="rail-vis"]')!.textContent).toBe(
      "off"
    );

    actFlush(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="toggle"]')!.click();
    });
    expect(container.querySelector('[data-testid="rail-vis"]')!.textContent).toBe(
      "on"
    );
    expect(loads.length).toBe(2);
  });

  it("3. outside provider, explicit isVisible prop still owns rail visibility", () => {
    function RailWithProp({ isVisible }: { isVisible: boolean }) {
      const feedVisible = useHomeFeedHostVisible();
      const effective = feedVisible !== null ? feedVisible : isVisible;
      return <span data-testid="rail">{effective ? "on" : "off"}</span>;
    }

    actFlush(() => {
      root.render(<RailWithProp isVisible={false} />);
    });
    expect(container.querySelector('[data-testid="rail"]')!.textContent).toBe(
      "off"
    );

    actFlush(() => {
      root.render(<RailWithProp isVisible={true} />);
    });
    expect(container.querySelector('[data-testid="rail"]')!.textContent).toBe(
      "on"
    );
  });
});

describe("Phase 3B.3B wiring (source)", () => {
  it("ProgressiveFeed presentation memo excludes isVisible; Home omits isVisible from renderItem deps", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const rootDir = process.cwd();
    const pf = fs.readFileSync(
      path.join(rootDir, "src/components/ProgressiveFeed.tsx"),
      "utf8"
    );
    const home = fs.readFileSync(
      path.join(rootDir, "src/sections/home/HomePostsSection.tsx"),
      "utf8"
    );
    expect(pf).toContain("presentedItemNodes");
    expect(pf).toMatch(
      /presentedItemNodes\s*=\s*useMemo\([\s\S]*?,\s*\[[^\]]*itemsToRender[^\]]*\]/
    );
    const memoBlock = pf.slice(
      pf.indexOf("const presentedItemNodes = useMemo"),
      pf.indexOf("]);", pf.indexOf("const presentedItemNodes = useMemo")) + 3
    );
    expect(memoBlock).not.toMatch(/\bisVisible\b/);
    expect(home).toContain("HomeFeedHostVisibleProvider");
    expect(home).toMatch(
      /renderItemWithRail\s*=\s*useCallback\([\s\S]*?\[[^\]]*\]/
    );
    const cbStart = home.indexOf("const renderItemWithRail = useCallback");
    const cbDeps = home.slice(
      home.indexOf("],", home.indexOf("[", cbStart + 40)),
      home.indexOf("];", home.indexOf("[", cbStart + 40)) + 2
    );
    // Deps array after callback body — locate the closing dependency list
    const depsMatch = home
      .slice(cbStart)
      .match(
        /matchedScheduleDayKeyFor,\s*\n\s*\],/
      );
    expect(depsMatch).toBeTruthy();
    const depsSection = home.slice(cbStart, cbStart + 3500);
    const lastBracket = depsSection.lastIndexOf("],");
    const depsOnly = depsSection.slice(
      depsSection.lastIndexOf("[", lastBracket),
      lastBracket + 1
    );
    expect(depsOnly).not.toMatch(/\bisVisible\b/);
    expect(home).toContain("useReleasePublishedListVideoOnHostHide");
    expect(home).toContain("PUBLISHED_LIST_VIDEO_HOST.home");
  });
});
