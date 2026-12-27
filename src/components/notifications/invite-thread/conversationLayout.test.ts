import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONVERSATION_BOTTOM_FADE_PX,
  conversationScrollPadBottomPx,
  composerBottomGapValue,
} from "./useInviteThreadKeyboardLayout";

describe("conversation bottom spacing and keyboard gap", () => {
  it("reserves outer chrome plus the DM fade without doubling keyboard lift", () => {
    expect(
      conversationScrollPadBottomPx({
        fallbackPx: 76,
        outerChromeHeightPx: 90,
        fadePx: CONVERSATION_BOTTOM_FADE_PX,
      }),
    ).toBe(90 + 28 + 8);
    expect(
      conversationScrollPadBottomPx({
        fallbackPx: 148,
        outerChromeHeightPx: 80,
        fadePx: 0,
      }),
    ).toBe(148);
  });

  it("uses keyboard height plus 6px on iOS and Android while the keyboard is open", () => {
    expect(composerBottomGapValue(320, true)).toBe("calc(320px + 0.375rem)");
    expect(composerBottomGapValue(320, false)).toBe("calc(320px + 0.375rem)");
    expect(composerBottomGapValue(0, true)).toBe(
      "max(0.5rem, calc(var(--safe-area-bottom-layout) - 20px))",
    );
    expect(composerBottomGapValue(0, false)).toBe(
      "max(0.5rem, var(--safe-area-bottom-layout))",
    );
  });

  it("does not subtract safe area from open-keyboard iOS lift", () => {
    const hook = readFileSync(
      join(
        process.cwd(),
        "src/components/notifications/invite-thread/useInviteThreadKeyboardLayout.ts",
      ),
      "utf8",
    );
    expect(hook).not.toContain("min(24px, var(--safe-area-bottom-layout))");
    expect(hook).toContain("bottomChromeOuterRef");
    expect(hook).toContain("conversationScrollPadBottomPx");
  });
});
