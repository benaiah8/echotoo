/**
 * Group Up request-note composer Android hardware Back contracts.
 * Composer owns Back; PeoplePage suppresses closePeople for the same event.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __getGroupUpRequestNoteComposerOpenCountForTests,
  __resetGroupUpRequestNoteComposerBackGuardForTests,
  notifyGroupUpRequestNoteComposerClosed,
  notifyGroupUpRequestNoteComposerOpened,
  releaseGroupUpRequestNoteComposerBackOwnership,
  resetGroupUpRequestNoteComposerBackGuard,
  shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer,
} from "./people/groupUpRequestNoteComposerBackGuard";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

afterEach(() => {
  __resetGroupUpRequestNoteComposerBackGuardForTests();
  vi.useRealTimers();
});

describe("groupUpRequestNoteComposerBackGuard", () => {
  it("suppresses while open and clears after reset", () => {
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      false
    );
    notifyGroupUpRequestNoteComposerOpened();
    expect(__getGroupUpRequestNoteComposerOpenCountForTests()).toBe(1);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );
    resetGroupUpRequestNoteComposerBackGuard();
    expect(__getGroupUpRequestNoteComposerOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      false
    );
  });

  it("keeps same-event grace after close; release ownership does not clear grace", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    notifyGroupUpRequestNoteComposerOpened();
    notifyGroupUpRequestNoteComposerClosed();
    expect(__getGroupUpRequestNoteComposerOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );

    releaseGroupUpRequestNoteComposerBackOwnership();
    expect(__getGroupUpRequestNoteComposerOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );

    vi.setSystemTime(1_000_000 + 201);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      false
    );
  });

  it("refcount stays open until matching closes", () => {
    notifyGroupUpRequestNoteComposerOpened();
    notifyGroupUpRequestNoteComposerOpened();
    notifyGroupUpRequestNoteComposerClosed();
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );
    expect(__getGroupUpRequestNoteComposerOpenCountForTests()).toBe(1);
    notifyGroupUpRequestNoteComposerClosed();
    expect(__getGroupUpRequestNoteComposerOpenCountForTests()).toBe(0);
  });
});

describe("GroupUpRequestNoteComposer Android Back wiring", () => {
  it("subscribes hardware Back with blur-first quiet dismiss and busy/exit-hold guards", () => {
    const ui = read("components/people/GroupUpRequestNoteComposer.tsx");
    expect(ui).toContain("subscribeAndroidHardwareBack");
    expect(ui).toContain("blurActiveEditableFirst");
    expect(ui).toContain("notifyGroupUpRequestNoteComposerOpened");
    expect(ui).toContain("notifyGroupUpRequestNoteComposerClosed");
    expect(ui).toContain("ownsHardwareBack = open || swipeExitHold");
    expect(ui).toContain("if (sheet.busy || swipeExitHold) return");
    expect(ui).toContain("dismissQuietRef.current()");
    expect(ui).toContain("sheet.onDismiss ?? sheet.onCancel");
    // Explicit Cancel still uses onCancel (toast path) — not replaced by quiet dismiss.
    expect(ui).toContain("onCancel();");
    expect(ui).toContain('data-group-up-request-note-cancel="true"');
    expect(ui).toContain("emitGroupUpComposerToast");
  });

  it("does not change shared BottomDrawer or swipe utility ownership", () => {
    const ui = read("components/people/GroupUpRequestNoteComposer.tsx");
    expect(ui).toContain("useOverlayContentSwipeDismiss");
    expect(ui).toContain("<BottomDrawer");
    const drawer = read("components/ui/BottomDrawer.tsx");
    expect(drawer).not.toContain("subscribeAndroidHardwareBack");
  });
});

describe("PeoplePage Group Up request-note Back suppression", () => {
  it("checks composer suppress before closePeople and resets on leave", () => {
    const page = read("pages/people/PeoplePage.tsx");
    expect(page).toContain(
      "shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer"
    );
    expect(page).toContain("resetGroupUpRequestNoteComposerBackGuard");
    const backBlock = page.slice(
      page.indexOf("subscribeAndroidHardwareBack(() => {"),
      page.indexOf("closePeople();")
    );
    expect(backBlock).toContain(
      "shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()"
    );
    expect(backBlock.indexOf("shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()")).toBeLessThan(
      backBlock.length
    );
  });
});
