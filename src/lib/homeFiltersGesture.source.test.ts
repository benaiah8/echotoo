/**
 * F4: Home Filters gesture ownership + diagnostics — source wiring.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("homeFiltersGesture (F4) source", () => {
  const topBar = read("src/components/HomeTopBar.tsx");
  const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
  const home = read("src/pages/HomePage.tsx");
  const debug = read("src/lib/echoFeedDebug.ts");
  const gesture = read("src/lib/homeFiltersOpenGesture.ts");

  it("1. TopBar marks open gesture on pointer-up open; consumes on click", () => {
    expect(topBar).toContain('from "../lib/homeFiltersOpenGesture"');
    expect(topBar).toContain("markHomeFiltersOpenGesture");
    expect(topBar).toContain("consumeHomeFiltersOpenGestureClick");
    expect(topBar).toContain("clearHomeFiltersOpenGesture");
    expect(topBar).toContain("const opening = !filtersOpen");
    expect(topBar).toContain("echoDebugNoteFilterGesture");
    expect(topBar).toContain('phase: "click_deduped"');
    expect(topBar).toContain('reason: "open_gesture"');
  });

  it("2. HomePage uses explicit open/close (not setFiltersOpen toggle)", () => {
    const fnAt = home.indexOf("const handleFilterClick = useCallback");
    expect(fnAt).toBeGreaterThan(-1);
    const fn = home.slice(fnAt, fnAt + 900);
    expect(fn).not.toContain("setFiltersOpen((v) => !v)");
    expect(fn).toContain("setFiltersOpen(true)");
    expect(fn).toContain("setFiltersOpen(false)");
    expect(fn).toContain('reason: "filters_control"');
    expect(fn).toContain('phase: "open_intent"');
  });

  it("3. overlay backdrop consumes open gesture before time window", () => {
    expect(overlay).toContain("consumeHomeFiltersOpenGestureClick");
    expect(overlay).toContain("noteHomeFiltersBackdropPointerDown");
    expect(overlay).toContain('reason: "backdrop_open_gesture"');
    expect(overlay).toContain("shouldIgnoreHomeFiltersBackdropClick");
    const backdropAt = overlay.indexOf('data-home-filters-backdrop="true"');
    const backdropBlock = overlay.slice(backdropAt, backdropAt + 900);
    expect(backdropBlock).toContain("onPointerDown");
    expect(backdropBlock).toContain("noteHomeFiltersBackdropPointerDown");
    const consumeAt = backdropBlock.indexOf("consumeHomeFiltersOpenGestureClick");
    const timeAt = backdropBlock.indexOf("shouldIgnoreHomeFiltersBackdropClick");
    expect(consumeAt).toBeGreaterThan(-1);
    expect(timeAt).toBeGreaterThan(consumeAt);
  });

  it("4. dismiss reasons are distinguished", () => {
    expect(overlay).toContain('applyTemporaryAndDismiss("done")');
    expect(overlay).toContain('applyTemporaryAndDismiss("backdrop")');
    expect(overlay).toContain('applyTemporaryAndDismissRef.current("escape")');
    expect(overlay).toContain(
      'applyTemporaryAndDismissRef.current("android_back")'
    );
    expect(overlay).toContain('playAnimatedDismiss("drag")');
    expect(overlay).toContain('phase: "close_intent"');
  });

  it("5. DEV filter_gesture event type and helper exist", () => {
    expect(debug).toContain('| "filter_gesture"');
    expect(debug).toContain("echoDebugNoteFilterGesture");
    expect(debug).toContain('phase: "overlay_committed"');
    expect(debug).toContain('phase: "overlay_closed"');
  });

  it("6. gesture module is time-unbounded ownership (no arbitrary timeout)", () => {
    expect(gesture).toContain("markHomeFiltersOpenGesture");
    expect(gesture).toContain("consumeHomeFiltersOpenGestureClick");
    expect(gesture).not.toContain("500");
    expect(gesture).not.toContain("DEDUPE");
    expect(gesture).not.toContain("setTimeout");
  });

  it("7. F3 scroll-to-top and pagination paths untouched by F4 HomePage edits", () => {
    expect(home).toContain("commitFilterScrollToTop");
    expect(home).toContain("planHomeFilterScrollToTop");
    expect(home).not.toContain("ignoreBackdropUntilMs");
  });
});
