/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ancestorRetainedPaneOwnsScroll,
  retainedPaneMaxScrollY,
  writeRetainedPaneScrollTop,
} from "./tabSwipe";
import { applyHomeBrowseScrollRestore } from "./homeBrowseScrollPosition";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("retained pane scroll ownership", () => {
  it("treats an owning retained pane as the mount scroll surface", () => {
    const pane = document.createElement("div");
    pane.setAttribute("data-tab", "home");
    pane.style.overflowY = "auto";
    const child = document.createElement("div");
    pane.appendChild(child);
    document.body.appendChild(pane);
    expect(ancestorRetainedPaneOwnsScroll(child)).toBe(true);
    pane.remove();
  });

  it("leaves document routes on window scrolling", () => {
    const page = document.createElement("div");
    document.body.appendChild(page);
    expect(ancestorRetainedPaneOwnsScroll(page)).toBe(false);
    page.remove();
  });

  it("writes Home restoration to the pane and leaves the window still", () => {
    const pane = document.createElement("div");
    pane.setAttribute("data-tab", "home");
    pane.style.overflowY = "auto";
    Object.defineProperty(pane, "scrollHeight", { value: 2000 });
    Object.defineProperty(pane, "clientHeight", { value: 700 });
    document.body.appendChild(pane);
    const windowScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    writeRetainedPaneScrollTop("home", 240);
    expect(pane.scrollTop).toBe(240);
    expect(windowScroll).not.toHaveBeenCalled();
    expect(retainedPaneMaxScrollY("home")).toBe(1300);
    expect(applyHomeBrowseScrollRestore(180)).toBe(180);
    expect(pane.scrollTop).toBe(180);
    expect(windowScroll).not.toHaveBeenCalled();
    windowScroll.mockRestore();
    pane.remove();
  });

  it("PrimaryPageContainer skips window reset inside an owning pane", () => {
    const container = read("src/components/container/PrimaryPageContainer.tsx");
    expect(container).toContain("ancestorRetainedPaneOwnsScroll(rootRef.current)");
    expect(container).toContain("window.scrollTo(0, 0)");
  });

  it("writes diagnostic Home restoration to the inner scroller", () => {
    const pane = document.createElement("div");
    pane.setAttribute("data-tab", "home");
    pane.style.overflowY = "hidden";
    const inner = document.createElement("div");
    inner.setAttribute("data-home-inner-scroll", "true");
    inner.style.overflowY = "auto";
    Object.defineProperty(inner, "scrollHeight", { value: 2000 });
    Object.defineProperty(inner, "clientHeight", { value: 700 });
    pane.appendChild(inner);
    document.body.appendChild(pane);
    const windowScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    writeRetainedPaneScrollTop("home", 160);
    expect(inner.scrollTop).toBe(160);
    expect(pane.scrollTop).toBe(0);
    expect(windowScroll).not.toHaveBeenCalled();
    windowScroll.mockRestore();
    pane.remove();
  });

  it("Home restoration no longer defaults to window.scrollTo", () => {
    const helpers = read("src/lib/homeBrowseScrollPosition.ts");
    expect(helpers).toContain('writeRetainedPaneScrollTop("home", y)');
    expect(helpers).toContain('retainedPaneMaxScrollY("home")');
    expect(helpers).not.toContain("window.scrollTo({ top: y, behavior: \"auto\" })");
  });
});
