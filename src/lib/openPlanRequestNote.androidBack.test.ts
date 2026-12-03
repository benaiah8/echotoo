/**
 * Open Plans request-note composer Android hardware Back contracts.
 * Composer owns Back; PeoplePage suppresses closePeople for the same event.
 * Mirrors groupUpRequestNote.androidBack.test.ts (Phase A parity).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __getOpenPlanRequestNoteComposerOpenCountForTests,
  __resetOpenPlanRequestNoteComposerBackGuardForTests,
  notifyOpenPlanRequestNoteComposerClosed,
  notifyOpenPlanRequestNoteComposerOpened,
  releaseOpenPlanRequestNoteComposerBackOwnership,
  resetOpenPlanRequestNoteComposerBackGuard,
  shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer,
} from "./people/openPlanRequestNoteComposerBackGuard";
import {
  __resetGroupUpRequestNoteComposerBackGuardForTests,
  notifyGroupUpRequestNoteComposerOpened,
  resetGroupUpRequestNoteComposerBackGuard,
  shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer,
} from "./people/groupUpRequestNoteComposerBackGuard";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

afterEach(() => {
  __resetOpenPlanRequestNoteComposerBackGuardForTests();
  __resetGroupUpRequestNoteComposerBackGuardForTests();
  vi.useRealTimers();
});

describe("openPlanRequestNoteComposerBackGuard", () => {
  it("suppresses while open and clears after reset", () => {
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      false
    );
    notifyOpenPlanRequestNoteComposerOpened();
    expect(__getOpenPlanRequestNoteComposerOpenCountForTests()).toBe(1);
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      true
    );
    resetOpenPlanRequestNoteComposerBackGuard();
    expect(__getOpenPlanRequestNoteComposerOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      false
    );
  });

  it("keeps same-event grace after close; release ownership does not clear grace", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    notifyOpenPlanRequestNoteComposerOpened();
    notifyOpenPlanRequestNoteComposerClosed();
    expect(__getOpenPlanRequestNoteComposerOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      true
    );

    releaseOpenPlanRequestNoteComposerBackOwnership();
    expect(__getOpenPlanRequestNoteComposerOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      true
    );

    vi.setSystemTime(1_000_000 + 201);
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      false
    );
  });

  it("does not interfere with Group Up suppress guard", () => {
    notifyOpenPlanRequestNoteComposerOpened();
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      true
    );
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      false
    );

    notifyGroupUpRequestNoteComposerOpened();
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );

    resetOpenPlanRequestNoteComposerBackGuard();
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      false
    );
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );

    resetGroupUpRequestNoteComposerBackGuard();
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      false
    );
  });
});

describe("OpenPlanRequestNoteComposer Android Back wiring", () => {
  it("subscribes hardware Back with blur-first quiet dismiss and busy/exit-hold guards", () => {
    const ui = read("components/people/OpenPlanRequestNoteComposer.tsx");
    expect(ui).toContain("subscribeAndroidHardwareBack");
    expect(ui).toContain("blurActiveEditableFirst");
    expect(ui).toContain("notifyOpenPlanRequestNoteComposerOpened");
    expect(ui).toContain("notifyOpenPlanRequestNoteComposerClosed");
    expect(ui).toContain("ownsHardwareBack = open || swipeExitHold");
    expect(ui).toContain("if (sheet.busy || swipeExitHold) return");
    expect(ui).toContain("dismissQuietRef.current()");
    expect(ui).toContain("sheet.onDismiss ?? sheet.onCancel");
    // Explicit Cancel still uses onCancel (toast path) — not replaced by quiet dismiss.
    expect(ui).toContain("onCancel();");
    expect(ui).toContain('data-open-plan-request-note-cancel="true"');
    expect(ui).toContain("emitOpenPlanComposerToast");
  });

  it("does not change shared BottomDrawer or swipe utility ownership", () => {
    const ui = read("components/people/OpenPlanRequestNoteComposer.tsx");
    expect(ui).toContain("useOverlayContentSwipeDismiss");
    expect(ui).toContain("<BottomDrawer");
    const drawer = read("components/ui/BottomDrawer.tsx");
    expect(drawer).not.toContain("subscribeAndroidHardwareBack");
  });
});

describe("PeoplePage Open Plans request-note Back suppression", () => {
  it("checks Open Plans and Group Up suppress before closePeople and resets both on leave", () => {
    const page = read("pages/people/PeoplePage.tsx");
    expect(page).toContain(
      "shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer"
    );
    expect(page).toContain("resetOpenPlanRequestNoteComposerBackGuard");
    expect(page).toContain(
      "shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer"
    );
    expect(page).toContain("resetGroupUpRequestNoteComposerBackGuard");
    const backBlock = page.slice(
      page.indexOf("subscribeAndroidHardwareBack(() => {"),
      page.indexOf("closePeople();")
    );
    expect(backBlock).toContain(
      "shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()"
    );
    expect(backBlock).toContain(
      "shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()"
    );
  });
});
