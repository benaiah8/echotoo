import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("Build 81 compositor and Home refresh contracts", () => {
  it("paints outgoing panes with translate3d and no scale", () => {
    const container = read("src/router/PersistentTabContainer.new.tsx");
    expect(container).toContain(
      'source.style.transform = `translate3d(${tabSwipeTranslateX("source", current.sign, next, width)}px, 0, 0)`',
    );
    expect(container).not.toContain("scale(${scale})");
    expect(container).not.toContain("tabSwipeOutgoingScale");
    expect(container).toContain("source.style.opacity = String(painted.opacity)");
    expect(container).toContain("source.style.maskImage = mask");
    expect(container).toContain(
      'incoming.style.transform = `translate3d(${tabSwipeTranslateX("incoming", current.sign, next, width)}px, 0, 0)`',
    );
  });

  it("keeps resting list shells free of transition and applies content-visibility only to feed items", () => {
    const presentation = read("src/lib/listItemPresentationClass.ts");
    expect(presentation).not.toContain("transition-opacity");
    expect(presentation).toContain("transition-[opacity,transform]");
    const css = read("src/index.css");
    expect(css).toContain(".feed-item");
    expect(css).toContain("content-visibility: auto");
    expect(css).toContain("animation: none");
    expect(read("src/router/PersistentTabContainer.new.tsx")).not.toContain(
      "content-visibility",
    );
    expect(read("src/components/BottomTab.tsx")).not.toContain(
      "content-visibility",
    );
  });

  it("shows the existing Home pull-to-refresh indicator for Home icon refresh", () => {
    const home = read("src/pages/HomePage.tsx");
    const hook = read("src/hooks/useHomePullToRefresh.ts");
    expect(hook).toContain("beginExternalRefresh");
    expect(home).toContain("beginHomeRefreshIndicator");
    expect(home).toContain('detail?.source === "home-tab"');
    expect(home).toContain("homeTabRefreshActiveRef");
    expect(home).toContain("Refreshing feed");
    expect(read("src/components/BottomTab.tsx")).toContain(
      'source: "home-tab"',
    );
  });
});
