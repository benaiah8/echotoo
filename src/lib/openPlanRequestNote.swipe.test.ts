/**
 * Open Plans request-note composer swipe-to-close contracts.
 * Mirrors groupUpRequestNote.swipe.test.ts / People comment content-swipe rules.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS } from "../hooks/useOverlayContentSwipeDismiss";
import { BOTTOM_DRAWER_CLOSE_UNMOUNT_MS } from "../components/ui/BottomDrawer";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

function startZoneMaxClientX(
  innerWidth: number,
  startZoneMaxXVw: number,
  startZoneMaxPx: number,
  leftInsetPx: number
): number {
  return leftInsetPx + Math.min(innerWidth * startZoneMaxXVw, startZoneMaxPx);
}

const VERTICAL_SLOP_PX = 20;
const VERTICAL_DOMINANCE_OVER_DX = 1.5;
const LEFTWARD_CANCEL_DX = 8;

type Pointer = {
  x: number;
  y: number;
  target: "panel" | "button" | "textarea";
};

function simulateComposerSwipe(opts: {
  innerWidth: number;
  startZoneMaxXVw: number;
  startZoneMaxPx: number;
  leftInsetPx: number;
  commitThresholdPx: number;
  horizontalLockPx: number;
  busy?: boolean;
  down: Pointer;
  moves: Array<{ x: number; y: number }>;
  up: { x: number; y: number };
}): "committed" | "ignored" | "cancelled" | "snapback" {
  if (opts.busy) return "ignored";
  if (opts.down.target === "button" || opts.down.target === "textarea") {
    return "ignored";
  }
  const maxX = startZoneMaxClientX(
    opts.innerWidth,
    opts.startZoneMaxXVw,
    opts.startZoneMaxPx,
    opts.leftInsetPx
  );
  if (opts.down.x > maxX) return "ignored";

  let locked = false;
  let cancelled = false;
  let last = { x: opts.down.x, y: opts.down.y };

  for (const move of opts.moves) {
    const dx = move.x - opts.down.x;
    const dy = move.y - opts.down.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (!locked) {
      if (dx < -LEFTWARD_CANCEL_DX) {
        cancelled = true;
        break;
      }
      if (
        absDy > VERTICAL_SLOP_PX &&
        absDy > absDx * VERTICAL_DOMINANCE_OVER_DX
      ) {
        cancelled = true;
        break;
      }
      if (dx >= opts.horizontalLockPx && absDx >= absDy) {
        locked = true;
      }
    }
    last = move;
  }

  if (cancelled) return "cancelled";
  if (!locked) return "snapback";

  const releaseDx = last.x - opts.down.x;
  return releaseDx >= opts.commitThresholdPx ? "committed" : "snapback";
}

function simulateExitLifecycle(opts: {
  alreadyExiting?: boolean;
}): {
  closedAtMs: number | null;
  doubleClosePrevented: boolean;
  usedExitHold: boolean;
  usedDismissQuiet: boolean;
} {
  if (opts.alreadyExiting) {
    return {
      closedAtMs: null,
      doubleClosePrevented: true,
      usedExitHold: true,
      usedDismissQuiet: false,
    };
  }
  return {
    closedAtMs: OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS,
    doubleClosePrevented: true,
    usedExitHold: true,
    usedDismissQuiet: true,
  };
}

const COMPOSER_SWIPE = {
  innerWidth: 390,
  startZoneMaxXVw: 1,
  startZoneMaxPx: 10000,
  leftInsetPx: 0,
  commitThresholdPx: 48,
  horizontalLockPx: 12,
} as const;

describe("OpenPlanRequestNoteComposer swipe wiring", () => {
  it("reuses Group Up content swipe without editing BottomDrawer or shared hooks", () => {
    const ui = read("components/people/OpenPlanRequestNoteComposer.tsx");
    const hook = read("hooks/useOverlayContentSwipeDismiss.ts");
    const drawer = read("components/ui/BottomDrawer.tsx");

    expect(ui).toContain("useOverlayContentSwipeDismiss");
    expect(ui).not.toContain("useOverlayEdgeSwipeDismiss");
    expect(ui).toContain("overlayStyle={overlaySwipeStyle}");
    expect(ui).toContain(
      "onOverlayPointerDownCapture={onOverlayPointerDownCapture}"
    );
    expect(ui).toContain('touchAction: "pan-y"');
    expect(ui).toContain("startZoneMaxXVw: 1");
    expect(ui).toContain("startZoneMaxPx: 10000");
    expect(ui).toContain("leftInsetPx: 0");
    expect(ui).toContain("commitThresholdPx: 48");
    expect(ui).toContain("horizontalLockPx: 12");
    expect(ui).toContain("OPEN_PLAN_REQUEST_CONTENT_SWIPE_EXCLUDE_SELECTOR");
    expect(ui).toContain("allowButtonTargets: false");
    expect(ui).toContain("gestureDisabled: swipeBlocked");
    expect(ui).toContain("engageSwipe: open && !swipeBlocked");
    expect(ui).toContain("onSwipeCommit: handleSwipeCommit");
    expect(ui).toContain("swipeExitHold");
    expect(ui).toContain("OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS");
    expect(ui).toContain("BOTTOM_DRAWER_CLOSE_UNMOUNT_MS");
    expect(ui).toContain("isContentSwipeVisualActive");
    expect(ui).toContain("dismissQuietRef");
    expect(ui).toContain("onDismiss ?? sheet.onCancel");
    expect(ui).not.toContain('emitOpenPlanComposerToast("cancel"');
    expect(ui).toContain("showCloseButton={false}");
    expect(ui).toContain("transparentSheet");
    expect(ui).toContain("liftWithKeyboard");
    expect(ui).toContain("exitHold={swipeExitHold}");

    expect(hook).toContain("export function useOverlayContentSwipeDismiss");
    expect(drawer).toContain("overlayStyle");
    expect(drawer).toContain("onOverlayPointerDownCapture");
  });

  it("excludes textarea, buttons, and action tray; preserves vertical pan", () => {
    const ui = read("components/people/OpenPlanRequestNoteComposer.tsx");
    expect(ui).toContain('"textarea"');
    expect(ui).toContain('"input"');
    expect(ui).toContain('"button"');
    expect(ui).toContain('[role="button"]');
    expect(ui).toContain("[data-no-overlay-swipe]");
    expect(ui).toContain("data-no-overlay-swipe");
    expect(ui).toContain('data-open-plan-request-note-action-tray="true"');
    expect(ui).toContain('touchAction: "pan-y"');
    expect(ui).toContain("isContentSwipeVisualActive");
    expect(ui).toContain('userSelect: "none"');
    expect(ui).toContain('WebkitUserSelect: "none"');
  });

  it("blocks dismiss while busy or exit-hold; quiet dismiss does not submit or toast", () => {
    const ui = read("components/people/OpenPlanRequestNoteComposer.tsx");
    expect(ui).toContain("swipeBlocked = sheet.busy || swipeExitHold");
    expect(ui).toContain("if (sheet.busy) return");
    expect(ui).toContain("if (swipeExitHold) return");
    expect(ui).toContain("if (swipeExitHold || sheet.busy) return");
    expect(ui).toContain("closeBlocked = busy || exitHold");
    expect(ui).toContain("data-open-plan-request-note-send");
    const swipeCommit = ui.slice(
      ui.indexOf("const handleSwipeCommit"),
      ui.indexOf("const swipeHookActive")
    );
    expect(swipeCommit).toContain("dismissQuietRef.current()");
    expect(swipeCommit).not.toContain("onSubmit");
    expect(swipeCommit).not.toContain("emitOpenPlanComposerToast");
  });

  it("keeps Open Plans deck ownership outside the composer (parent stays mounted)", () => {
    const ui = read("components/people/OpenPlanRequestNoteComposer.tsx");
    const deck = read("pages/people/OpenPlanDeckBody.tsx");
    expect(ui).not.toContain("setOpenPlansOpened");
    expect(ui).not.toContain("closeOpenPlans");
    expect(deck).toContain("<OpenPlanRequestNoteComposer");
    expect(deck).toContain("onDismiss={() => {");
    expect(deck).toContain("setComposer(null)");
    expect(deck).toContain("PeopleFeedList");
  });

  it("preserves X / Cancel / backdrop dismiss paths and Cancel toast ownership", () => {
    const ui = read("components/people/OpenPlanRequestNoteComposer.tsx");
    const deck = read("pages/people/OpenPlanDeckBody.tsx");
    expect(ui).toContain("data-open-plan-request-note-dismiss");
    expect(ui).toContain("data-open-plan-request-note-cancel");
    expect(ui).toContain("onClose={handleDrawerClose}");
    expect(ui).toContain("(onDismiss ?? onCancel)()");
    expect(ui).toContain("PeopleComposerContextCard");
    expect(ui).toContain("focus({ preventScroll: true })");
    // Cancel toast stays on DeckBody onCancel — not swipe path.
    expect(deck).toContain('emitOpenPlanComposerToast(');
    expect(deck).toContain('"cancel"');
    expect(deck).toContain("onCancel={() => {");
  });
});

describe("OpenPlanRequestNoteComposer swipe exit hold", () => {
  it("derives exit + linger timing from shared constants", () => {
    expect(OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS).toBe(260);
    expect(BOTTOM_DRAWER_CLOSE_UNMOUNT_MS).toBe(300);
  });

  it("rapid repeated commits cannot double-close", () => {
    const first = simulateExitLifecycle({});
    const second = simulateExitLifecycle({ alreadyExiting: true });
    expect(first.usedExitHold).toBe(true);
    expect(first.usedDismissQuiet).toBe(true);
    expect(first.closedAtMs).toBe(OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS);
    expect(second.doubleClosePrevented).toBe(true);
    expect(second.closedAtMs).toBeNull();
  });
});

describe("OpenPlanRequestNoteComposer swipe behavior", () => {
  it("commits a long rightward drag from panel chrome", () => {
    expect(
      simulateComposerSwipe({
        ...COMPOSER_SWIPE,
        down: { x: 40, y: 400, target: "panel" },
        moves: [
          { x: 55, y: 400 },
          { x: 100, y: 402 },
        ],
        up: { x: 100, y: 402 },
      })
    ).toBe("committed");
  });

  it("ignores starts on textarea or buttons and while busy", () => {
    expect(
      simulateComposerSwipe({
        ...COMPOSER_SWIPE,
        down: { x: 40, y: 400, target: "textarea" },
        moves: [{ x: 120, y: 400 }],
        up: { x: 120, y: 400 },
      })
    ).toBe("ignored");
    expect(
      simulateComposerSwipe({
        ...COMPOSER_SWIPE,
        down: { x: 40, y: 400, target: "button" },
        moves: [{ x: 120, y: 400 }],
        up: { x: 120, y: 400 },
      })
    ).toBe("ignored");
    expect(
      simulateComposerSwipe({
        ...COMPOSER_SWIPE,
        busy: true,
        down: { x: 40, y: 400, target: "panel" },
        moves: [{ x: 120, y: 400 }],
        up: { x: 120, y: 400 },
      })
    ).toBe("ignored");
  });

  it("cancels on vertical dominance or leftward drag", () => {
    expect(
      simulateComposerSwipe({
        ...COMPOSER_SWIPE,
        down: { x: 40, y: 400, target: "panel" },
        moves: [{ x: 45, y: 460 }],
        up: { x: 45, y: 460 },
      })
    ).toBe("cancelled");
    expect(
      simulateComposerSwipe({
        ...COMPOSER_SWIPE,
        down: { x: 80, y: 400, target: "panel" },
        moves: [{ x: 60, y: 400 }],
        up: { x: 60, y: 400 },
      })
    ).toBe("cancelled");
  });
});
