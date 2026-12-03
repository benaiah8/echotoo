/**
 * F2: Home filters backdrop protection after pointer-up open.
 * Pure deadline contract + overlay wiring — no full mount / network.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS } from "./completedPointerTap";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

/**
 * Must match `shouldIgnoreHomeFiltersBackdropClick` in HomeFiltersOverlay.tsx.
 * Kept local so the overlay file only exports the component (react-refresh).
 */
function shouldIgnoreHomeFiltersBackdropClick(
  nowMs: number,
  ignoreUntilMs: number,
): boolean {
  return ignoreUntilMs > 0 && nowMs < ignoreUntilMs;
}

/** Mirrors the overlay's closed→open arming (deadline = openAt + window). */
function armDeadline(openAtMs: number): number {
  return openAtMs + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS;
}

describe("homeFiltersBackdropProtection (F2)", () => {
  it("1. immediate backdrop click after open is ignored (opening gesture)", () => {
    const openAt = 1000;
    const deadline = armDeadline(openAt);
    expect(shouldIgnoreHomeFiltersBackdropClick(openAt + 1, deadline)).toBe(
      true,
    );
    expect(
      shouldIgnoreHomeFiltersBackdropClick(
        openAt + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS - 1,
        deadline,
      ),
    ).toBe(true);
  });

  it("2. backdrop click after the protection deadline dismisses", () => {
    const openAt = 1000;
    const deadline = armDeadline(openAt);
    expect(
      shouldIgnoreHomeFiltersBackdropClick(
        openAt + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS,
        deadline,
      ),
    ).toBe(false);
    expect(
      shouldIgnoreHomeFiltersBackdropClick(
        openAt + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS + 50,
        deadline,
      ),
    ).toBe(false);
  });

  it("3. reopen arms a fresh deadline", () => {
    const firstOpen = 1000;
    const firstDeadline = armDeadline(firstOpen);
    const secondOpen = firstOpen + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS + 200;
    const secondDeadline = armDeadline(secondOpen);
    expect(secondDeadline).toBeGreaterThan(firstDeadline);
    expect(
      shouldIgnoreHomeFiltersBackdropClick(secondOpen + 10, secondDeadline),
    ).toBe(true);
    expect(
      shouldIgnoreHomeFiltersBackdropClick(
        secondOpen + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS,
        secondDeadline,
      ),
    ).toBe(false);
  });

  it("4. holding the same deadline across 'rerenders' does not extend protection", () => {
    const openAt = 5000;
    const deadline = armDeadline(openAt);
    // Simulate later renders reading the same ref value (not re-armed).
    const afterRerenderDeadline = deadline;
    expect(afterRerenderDeadline).toBe(deadline);
    expect(
      shouldIgnoreHomeFiltersBackdropClick(
        openAt + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS + 1,
        afterRerenderDeadline,
      ),
    ).toBe(false);
  });

  it("5. Done / Back dismissal paths stay independent of backdrop protection", () => {
    const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
    const doneAt = overlay.indexOf('aria-label="Done"');
    expect(doneAt).toBeGreaterThan(-1);
    const doneBlock = overlay.slice(doneAt, doneAt + 280);
    expect(doneBlock).toContain('onClick={() => applyTemporaryAndDismiss("done")}');
    expect(doneBlock).not.toContain("shouldIgnoreHomeFiltersBackdropClick");

    // Usage site (not the import line).
    const backCallAt = overlay.indexOf("subscribeAndroidHardwareBack(() => {");
    expect(backCallAt).toBeGreaterThan(-1);
    const backBlock = overlay.slice(backCallAt, backCallAt + 320);
    expect(backBlock).toContain(
      'applyTemporaryAndDismissRef.current("android_back")'
    );
    expect(backBlock).not.toContain("shouldIgnoreHomeFiltersBackdropClick");

    const escapeAt = overlay.indexOf('e.key === "Escape"');
    expect(escapeAt).toBeGreaterThan(-1);
    const escapeBlock = overlay.slice(escapeAt, escapeAt + 320);
    expect(escapeBlock).toContain(
      'applyTemporaryAndDismissRef.current("escape")'
    );
    expect(escapeBlock).not.toContain("shouldIgnoreHomeFiltersBackdropClick");
  });

  it("6. overlay wiring: arm once on closed→open; backdrop gates dismiss; shared helper untouched", () => {
    const overlay = read("src/components/home/HomeFiltersOverlay.tsx");
    const shared = read("src/lib/completedPointerTap.ts");
    const topBar = read("src/components/HomeTopBar.tsx");
    const home = read("src/pages/HomePage.tsx");

    expect(overlay).toContain('from "../../lib/completedPointerTap"');
    expect(overlay).toContain("DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS");
    expect(overlay).toContain("ignoreBackdropUntilMsRef");
    expect(overlay).toContain(
      "performance.now() + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS",
    );
    expect(overlay).toContain("shouldIgnoreHomeFiltersBackdropClick");
    expect(overlay).toContain(
      "return ignoreUntilMs > 0 && nowMs < ignoreUntilMs;",
    );

    // Arm only inside the open branch of the trackedOpen transition.
    const trackedBlockStart = overlay.indexOf("if (open !== trackedOpen)");
    const trackedBlockEnd = overlay.indexOf(
      "useOverlayBackgroundScrollLock(open)",
      trackedBlockStart,
    );

    const trackedBlock = overlay.slice(trackedBlockStart, trackedBlockEnd);
    expect(trackedBlock).toContain("if (open) {");
    expect(trackedBlock).toContain("ignoreBackdropUntilMsRef.current =");
    expect(trackedBlock).toContain(
      "performance.now() + DEFAULT_COMPLETED_TAP_CLICK_DEDUPE_MS",
    );

    // Backdrop uses the gate; Done does not.
    expect(overlay).toContain('data-home-filters-backdrop="true"');
    const backdropAt = overlay.indexOf('data-home-filters-backdrop="true"');
    const backdropBlock = overlay.slice(backdropAt, backdropAt + 1400);
    expect(backdropBlock).toContain("shouldIgnoreHomeFiltersBackdropClick");
    expect(backdropBlock).toContain('applyTemporaryAndDismiss("backdrop")');

    // Isolation: do not rewrite shared tap helper for F2; F4 may touch TopBar/Home.
    expect(shared).not.toContain("ignoreBackdropUntilMs");
    expect(shared).not.toContain("HomeFilters");
    expect(topBar).not.toContain("ignoreBackdropUntilMs");
    expect(home).not.toContain("ignoreBackdropUntilMs");
    expect(home).toContain("onCloseFilters={handleCloseHomeFilters}");
  });

  it("7. unset deadline never blocks (keyboard/AT open safety)", () => {
    expect(shouldIgnoreHomeFiltersBackdropClick(1000, 0)).toBe(false);
    expect(shouldIgnoreHomeFiltersBackdropClick(1000, -1)).toBe(false);
  });
});
