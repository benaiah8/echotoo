/**
 * Group Up Requesters overlay Android hardware Back contracts.
 * Overlay owns Back; nested RequesterProfileOverlay keeps top-layer priority.
 * PeoplePage does not wire this Messages-only guard (Phase C cleanup).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __getGroupUpRequestersOverlayOpenCountForTests,
  __resetGroupUpRequestersOverlayBackGuardForTests,
  notifyGroupUpRequestersOverlayClosed,
  notifyGroupUpRequestersOverlayOpened,
  releaseGroupUpRequestersOverlayBackOwnership,
  resetGroupUpRequestersOverlayBackGuard,
  shouldSuppressUnderlyingBackForGroupUpRequestersOverlay,
} from "./people/groupUpRequestersOverlayBackGuard";
import {
  __resetGroupUpRequestNoteComposerBackGuardForTests,
  notifyGroupUpRequestNoteComposerOpened,
  shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer,
} from "./people/groupUpRequestNoteComposerBackGuard";
import {
  __resetOpenPlanRequestNoteComposerBackGuardForTests,
  notifyOpenPlanRequestNoteComposerOpened,
  shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer,
} from "./people/openPlanRequestNoteComposerBackGuard";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

afterEach(() => {
  __resetGroupUpRequestersOverlayBackGuardForTests();
  __resetGroupUpRequestNoteComposerBackGuardForTests();
  __resetOpenPlanRequestNoteComposerBackGuardForTests();
  vi.useRealTimers();
});

describe("groupUpRequestersOverlayBackGuard", () => {
  it("suppresses while open and clears after reset", () => {
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      false
    );
    notifyGroupUpRequestersOverlayOpened();
    expect(__getGroupUpRequestersOverlayOpenCountForTests()).toBe(1);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      true
    );
    resetGroupUpRequestersOverlayBackGuard();
    expect(__getGroupUpRequestersOverlayOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      false
    );
  });

  it("keeps same-event grace after close; release ownership does not clear grace", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    notifyGroupUpRequestersOverlayOpened();
    notifyGroupUpRequestersOverlayClosed();
    expect(__getGroupUpRequestersOverlayOpenCountForTests()).toBe(0);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      true
    );

    releaseGroupUpRequestersOverlayBackOwnership();
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      true
    );

    vi.setSystemTime(1_000_000 + 201);
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      false
    );
  });

  it("does not interfere with Group Up / Open Plans composer guards", () => {
    notifyGroupUpRequestersOverlayOpened();
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      true
    );
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      false
    );
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      false
    );

    notifyGroupUpRequestNoteComposerOpened();
    notifyOpenPlanRequestNoteComposerOpened();
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      true
    );

    resetGroupUpRequestersOverlayBackGuard();
    expect(shouldSuppressUnderlyingBackForGroupUpRequestersOverlay()).toBe(
      false
    );
    expect(shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer()).toBe(
      true
    );
    expect(shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer()).toBe(
      true
    );
  });
});

describe("GroupUpRequestersOverlay Android Back wiring", () => {
  it("subscribes hardware Back, defers to nested profile, quietly closes overlay", () => {
    const ui = read("components/messages/GroupUpRequestersOverlay.tsx");
    expect(ui).toContain("subscribeAndroidHardwareBack");
    expect(ui).toContain("notifyGroupUpRequestersOverlayOpened");
    expect(ui).toContain("notifyGroupUpRequestersOverlayClosed");
    expect(ui).toContain("profilePreviewRef");
    expect(ui).toContain("if (profilePreviewRef.current) return");
    expect(ui).toContain("closeGroupUpRequestersOverlay()");
    // Quiet dismiss — no accept/decline from the Back path.
    const backAt = ui.indexOf("subscribeAndroidHardwareBack(() => {");
    expect(backAt).toBeGreaterThan(-1);
    const backBlock = ui.slice(backAt, backAt + 350);
    expect(backBlock).toContain("if (profilePreviewRef.current) return");
    expect(backBlock).toContain("closeGroupUpRequestersOverlay()");
    expect(backBlock).not.toContain("handleAccept");
    expect(backBlock).not.toContain("handleDecline");
    expect(backBlock).not.toContain("toast");
  });

  it("keeps nested RequesterProfileOverlay as the top Back owner (no duplicate synthetic history on sheet)", () => {
    const ui = read("components/messages/GroupUpRequestersOverlay.tsx");
    expect(ui).toContain("RequesterProfileOverlay");
    expect(ui).not.toContain("useInviteOverlaySyntheticHistory");
    const profile = read("components/messages/RequesterProfileOverlay.tsx");
    expect(profile).toContain("useInviteOverlaySyntheticHistory");
    const historyHook = read("hooks/useInviteOverlaySyntheticHistory.ts");
    expect(historyHook).toContain("subscribeAndroidHardwareBack");
  });

  it("does not change shared BottomDrawer ownership", () => {
    const drawer = read("components/ui/BottomDrawer.tsx");
    expect(drawer).not.toContain("subscribeAndroidHardwareBack");
  });
});

describe("PeoplePage does not wire Requesters Back suppress", () => {
  it("keeps Phase A/B composer guards and omits Requesters People suppress", () => {
    const page = read("pages/people/PeoplePage.tsx");
    expect(page).not.toContain(
      "shouldSuppressUnderlyingBackForGroupUpRequestersOverlay"
    );
    expect(page).not.toContain("resetGroupUpRequestersOverlayBackGuard");
    expect(page).not.toContain("groupUpRequestersOverlayBackGuard");
    expect(page).toContain(
      "shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer"
    );
    expect(page).toContain(
      "shouldSuppressUnderlyingBackForOpenPlanRequestNoteComposer"
    );
    expect(page).toContain("resetGroupUpRequestNoteComposerBackGuard");
    expect(page).toContain("resetOpenPlanRequestNoteComposerBackGuard");
  });
});
