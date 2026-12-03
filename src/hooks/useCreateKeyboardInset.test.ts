import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  KEYBOARD_LAYOUT_SHRUNK_PX,
  KEYBOARD_OPEN_THRESHOLD_PX,
  resolveKeyboardInsetPx,
} from "./useCreateKeyboardInset";

describe("resolveKeyboardInsetPx", () => {
  it("Android with significant layout shrink and large vvInset does not return a full duplicate lift", () => {
    const shrink = KEYBOARD_LAYOUT_SHRUNK_PX + 220;
    const vvInset = 300;
    const inset = resolveKeyboardInsetPx({
      platform: "android",
      vvInset,
      capInset: 300,
      layoutShrinkPx: shrink,
    });
    expect(inset).toBe(Math.max(0, vvInset - shrink));
    expect(inset).toBeLessThan(KEYBOARD_OPEN_THRESHOLD_PX);
    expect(inset).not.toBe(vvInset);
  });

  it("Android with layout shrink keeps only a residual vv gap", () => {
    const shrink = KEYBOARD_LAYOUT_SHRUNK_PX + 200;
    const vvInset = shrink + 24;
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset,
        capInset: 0,
        layoutShrinkPx: shrink,
      })
    ).toBe(24);
  });

  it("Android without layout shrink keeps a large vvInset lift", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 280,
        capInset: 0,
        layoutShrinkPx: 0,
      })
    ).toBe(280);
  });

  it("Android without layout shrink keeps Capacitor keyboard height fallback when vv residual is zero", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 0,
        capInset: 290,
        layoutShrinkPx: 0,
        vvOffsetTop: 0,
      })
    ).toBe(290);
  });

  it("Android overlay prefers positive sub-threshold vv residual over full Cap height", () => {
    // Captured: ih 832, vvH 474, offsetTop 338 → vvInset 20; Cap ≈ 358.
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 20,
        capInset: 358,
        layoutShrinkPx: 0,
        vvOffsetTop: 338,
      })
    ).toBe(20);
  });

  it("Android overlay zero residual with meaningful pan does not apply full Cap lift (device before-typing)", () => {
    // Captured: ih 832, vvH 474, offsetTop 358 → vvInset 0; Cap ≈ 358.
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 0,
        capInset: 358,
        layoutShrinkPx: 0,
        vvOffsetTop: 358,
      })
    ).toBe(0);
  });

  it("Android overlay keeps vv residual when it exceeds open threshold (device after-typing)", () => {
    // Captured: ih 832, vvH 474, offsetTop 277 → vvInset 82; Cap ≈ 358.
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 82,
        capInset: 358,
        layoutShrinkPx: 0,
        vvOffsetTop: 277,
      })
    ).toBe(82);
  });

  it("Android overlay viewport updates stay on vv residual authority without Cap jump", () => {
    const before = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: 0,
      capInset: 358,
      layoutShrinkPx: 0,
      vvOffsetTop: 358,
    });
    const after = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: 82,
      capInset: 358,
      layoutShrinkPx: 0,
      vvOffsetTop: 277,
    });
    expect(before).toBe(0);
    expect(after).toBe(82);
    expect(Math.abs(after - before)).toBeLessThan(358 - 82);
  });

  it("Android with layout shrink and small vvInset ignores Capacitor height", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 12,
        capInset: 300,
        layoutShrinkPx: KEYBOARD_LAYOUT_SHRUNK_PX + 100,
      })
    ).toBe(12);
  });

  it("transient zero residual on Android overlay still uses Cap until vv pans or reports a gap", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 0,
        capInset: 358,
        layoutShrinkPx: 0,
        vvOffsetTop: 0,
      })
    ).toBe(358);
  });

  it("omitted vvOffsetTop defaults to zero and preserves Cap transitional fallback", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 0,
        capInset: 358,
        layoutShrinkPx: 0,
      })
    ).toBe(358);
  });

  it("web without Capacitor uses visualViewport residual only", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "web",
        vvInset: 120,
        capInset: 300,
        layoutShrinkPx: 0,
        vvOffsetTop: 200,
      })
    ).toBe(120);
    expect(
      resolveKeyboardInsetPx({
        platform: "web",
        vvInset: 20,
        capInset: 358,
        layoutShrinkPx: 0,
      })
    ).toBe(20);
    expect(
      resolveKeyboardInsetPx({
        platform: "web",
        vvInset: 0,
        capInset: 358,
        layoutShrinkPx: 0,
        vvOffsetTop: 358,
      })
    ).toBe(0);
  });

  it("keyboard closed metrics resolve to zero", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 0,
        capInset: 0,
        layoutShrinkPx: 0,
        vvOffsetTop: 0,
      })
    ).toBe(0);
    expect(
      resolveKeyboardInsetPx({
        platform: "ios",
        vvInset: 0,
        capInset: 0,
        layoutShrinkPx: 0,
        vvOffsetTop: 100,
      })
    ).toBe(0);
  });

  it("repeated open/close style inputs do not leave a stale positive inset", () => {
    const open = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: 260,
      capInset: 260,
      layoutShrinkPx: 0,
    });
    expect(open).toBe(260);
    const closed = resolveKeyboardInsetPx({
      platform: "android",
      vvInset: 0,
      capInset: 0,
      layoutShrinkPx: 0,
      vvOffsetTop: 0,
    });
    expect(closed).toBe(0);
  });

  it("iOS large vvInset path is unchanged", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "ios",
        vvInset: 310,
        capInset: 310,
        layoutShrinkPx: KEYBOARD_LAYOUT_SHRUNK_PX + 150,
        vvOffsetTop: 200,
      })
    ).toBe(310);
  });

  it("iOS with small vvInset and shrink uses cap residual", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "ios",
        vvInset: 10,
        capInset: 300,
        layoutShrinkPx: 120,
      })
    ).toBe(Math.max(0, 10, 300 - 120));
  });

  it("iOS overlay without shrink still prefers Cap when vv residual is sub-threshold", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "ios",
        vvInset: 20,
        capInset: 358,
        layoutShrinkPx: 0,
        vvOffsetTop: 338,
      })
    ).toBe(358);
  });

  it("iOS does not apply Android zero-residual pan rule", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "ios",
        vvInset: 0,
        capInset: 358,
        layoutShrinkPx: 0,
        vvOffsetTop: 358,
      })
    ).toBe(358);
  });

  it("never returns a negative inset", () => {
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 100,
        capInset: 0,
        layoutShrinkPx: KEYBOARD_LAYOUT_SHRUNK_PX + 200,
      })
    ).toBe(0);
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: -20,
        capInset: -5,
        layoutShrinkPx: -10,
        vvOffsetTop: -40,
      })
    ).toBe(0);
  });

  it("keeps open-threshold and shrink-threshold semantics", () => {
    expect(KEYBOARD_OPEN_THRESHOLD_PX).toBe(48);
    expect(KEYBOARD_LAYOUT_SHRUNK_PX).toBe(80);
    // Shrink exactly at the threshold is not treated as resized.
    expect(
      resolveKeyboardInsetPx({
        platform: "android",
        vvInset: 200,
        capInset: 0,
        layoutShrinkPx: KEYBOARD_LAYOUT_SHRUNK_PX,
      })
    ).toBe(200);
  });
});

describe("useCreateKeyboardInset enabled lifecycle (source)", () => {
  const hook = readFileSync(
    join(__dirname, "useCreateKeyboardInset.ts"),
    "utf8"
  );

  it("defaults enabled to true via enabled ?? true", () => {
    expect(hook).toContain("options?: UseCreateKeyboardInsetOptions");
    expect(hook).toContain("const enabled = options?.enabled ?? true");
  });

  it("gates viewport and Cap subscriptions on enabled", () => {
    expect(hook).toContain("useLayoutEffect(() => {");
    expect(hook).toMatch(/if \(!enabled\) \{\s*resetInsetState\(\);\s*return;/);
    expect(hook).toMatch(
      /if \(!enabled\) return;\s*if \(!Capacitor\.isNativePlatform\(\)\) return;/
    );
    expect(hook).toContain('vv?.addEventListener("resize", scheduleUpdate)');
    expect(hook).toContain('vv?.addEventListener("scroll", scheduleUpdate)');
    expect(hook).toContain('window.addEventListener("resize", scheduleUpdate)');
  });

  it("resets inset state when disabled and returns zero inset", () => {
    expect(hook).toContain("const resetInsetState = useCallback(() => {");
    expect(hook).toContain("setVvInset(0)");
    expect(hook).toContain("setVvOffsetTop(0)");
    expect(hook).toContain("setCapInset(0)");
    expect(hook).toContain("setLayoutShrinkPx(0)");
    expect(hook).toMatch(
      /const keyboardInsetPx = enabled\s*\?\s*resolveKeyboardInsetPx\([\s\S]*?\)\s*:\s*0/
    );
  });

  it("remeasures viewport immediately when enabled", () => {
    const layout = hook.slice(hook.indexOf("useLayoutEffect(() => {"));
    expect(layout).toContain("updateViewportMetrics();");
    expect(layout.indexOf("updateViewportMetrics();")).toBeLessThan(
      layout.indexOf('vv?.addEventListener("resize"')
    );
  });

  it("uses cancelled + remove-on-assignment for late Cap handles", () => {
    expect(hook).toContain("let cancelled = false");
    expect(hook).toContain(
      "const track = (handle: CapKeyboardHandle | undefined) => {"
    );
    expect(hook).toMatch(
      /if \(cancelled\) \{\s*void handle\.remove\(\);\s*return;/
    );
    expect(hook).toContain("cancelled = true");
    expect(hook).toContain("if (cancelled) return;");
    expect(hook).not.toContain("removeAllListeners");
  });

  it("registers the four Cap keyboard events when native and enabled", () => {
    expect(hook).toContain('Keyboard.addListener("keyboardWillShow"');
    expect(hook).toContain('Keyboard.addListener("keyboardDidShow"');
    expect(hook).toContain('Keyboard.addListener("keyboardWillHide"');
    expect(hook).toContain('Keyboard.addListener("keyboardDidHide"');
  });

  it("does not alter resolveKeyboardInsetPx Android overlay authority", () => {
    expect(hook).toContain("vvOffsetTop > OPEN_THRESHOLD_PX");
    expect(hook).toContain("export function resolveKeyboardInsetPx");
  });
});
