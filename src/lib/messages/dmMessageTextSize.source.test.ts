/**
 * M7.3B — Source wiring for bubble CSS var + boot init (no chat UI controls).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("M7.3B message text size wiring", () => {
  const page = read("src/pages/messages/DirectMessagePage.tsx");
  const app = read("src/App.tsx");
  const replyQuote = read("src/components/messages/DmReplyQuote.tsx");

  it("8–9) DM/group + shared-post notes use CSS var via dmTextBubbleClass", () => {
    const helperStart = page.indexOf("function dmTextBubbleClass");
    const helperEnd = page.indexOf("function duoCommentBubbleClass");
    const helper = page.slice(helperStart, helperEnd);
    expect(helper).toContain(
      "text-[length:var(--dm-bubble-font-size,14px)] leading-snug"
    );
    expect(helper).not.toContain("text-[14px]");
    expect(helper).not.toContain("text-[15px]");
    expect(page).toContain("return dmTextBubbleClass(mine)");
    expect(page).toContain("<div className={dmTextBubbleClass(mine)}>");
  });

  it("10–11) composer and reply quotes unchanged", () => {
    expect(page).toContain("text-base text-[var(--text)]");
    expect(replyQuote).toContain("text-[11px]");
    expect(replyQuote).toContain("text-[12px] leading-snug");
  });

  it("12) no permanent chat chrome for text size (menu-only in M7.3C)", () => {
    // Preference is applied via long-press sheet, not a sticky chat control.
    expect(page).not.toMatch(/data-dm-message-text-size-control/);
    expect(page).not.toContain("Message text size");
    expect(page).toContain("canTextSize=");
  });

  it("boots preference beside theme init", () => {
    expect(app).toContain("initDmMessageTextSize");
    expect(app).toContain("applyTheme(getInitialTheme())");
    const themeAt = app.indexOf("applyTheme(getInitialTheme())");
    const sizeAt = app.indexOf("initDmMessageTextSize()");
    expect(themeAt).toBeGreaterThan(-1);
    expect(sizeAt).toBeGreaterThan(themeAt);
  });
});
