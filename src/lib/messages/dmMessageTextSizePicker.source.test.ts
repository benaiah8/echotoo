/**
 * M7.3C — Long-press Text size action + secondary picker (source/unit evidence).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyDmMessageTextSize,
  canShowMessageTextSizeAction,
  DM_BUBBLE_FONT_SIZE_CSS_VAR,
  DM_MESSAGE_TEXT_SIZE_STORAGE_KEY,
} from "./dmMessageTextSize";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("canShowMessageTextSizeAction", () => {
  it("1–5) eligible kinds; not admin/own-gated; match_context excluded", () => {
    expect(canShowMessageTextSizeAction("text")).toBe(true);
    expect(canShowMessageTextSizeAction("image")).toBe(true);
    expect(canShowMessageTextSizeAction("shared_post")).toBe(true);
    expect(canShowMessageTextSizeAction("match_context")).toBe(false);
    expect(canShowMessageTextSizeAction(null)).toBe(false);
  });
});

describe("M7.3C sheet + page wiring", () => {
  const sheet = read("src/components/messages/DmMessageActionsSheet.tsx");
  const page = read("src/pages/messages/DirectMessagePage.tsx");

  it("1–4) Text size action for eligible messages; DM+group; not admin/own gated", () => {
    expect(sheet).toContain('data-dm-message-action-pill="text-size"');
    expect(sheet).toContain("canTextSize");
    expect(page).toContain("canShowMessageTextSizeAction");
    expect(page).toContain("canTextSize=");
    expect(page).toContain("!membershipInactive");
    // Must not require admin or mine for text size.
    const canTextBlock = page.slice(
      page.indexOf("canTextSize="),
      page.indexOf("pinBusy=")
    );
    expect(canTextBlock).not.toContain("isGroupAdmin");
    expect(canTextBlock).not.toContain("viewerUserId");
    expect(canTextBlock).not.toContain("sender_user_id");
  });

  it("6–7) Text size opens picker that replaces action list", () => {
    expect(sheet).toContain('setPanel("textSize")');
    expect(sheet).toContain('data-dm-message-actions-panel={panel}');
    expect(sheet).toContain('data-dm-message-action-pill="text-size-back"');
    expect(sheet).toContain('data-dm-message-action-pill={`text-size-${size}`}');
    expect(sheet).toContain("DM_MESSAGE_TEXT_SIZE_OPTIONS.map");
    // Picker and primary actions are mutually exclusive branches.
    expect(sheet).toContain('panel === "textSize"');
  });

  it("8–13) apply preference, indicate selection, close, reset on dismiss", () => {
    expect(sheet).toContain("applyDmMessageTextSize(size)");
    expect(sheet).toContain("aria-checked={selected}");
    expect(sheet).toContain("data-dm-message-text-size-selected");
    expect(sheet).toContain("PiCheck");
    expect(sheet).toContain("onClose()");
    expect(sheet).toContain('setPanel("actions")');
    expect(sheet).toMatch(/if\s*\(\s*!open\s*\)/);
  });

  it("15) chat switch clears messageActions (resets picker with open=false)", () => {
    expect(page).toContain("setMessageActions(null)");
  });

  it("18) Reply/Copy/Edit/Pin pills remain", () => {
    expect(sheet).toContain('data-dm-message-action-pill="reply"');
    expect(sheet).toContain('data-dm-message-action-pill="copy"');
    expect(sheet).toContain('data-dm-message-action-pill="edit"');
    expect(sheet).toContain('data-dm-message-action-pill="pin"');
    expect(sheet).toContain('data-dm-message-action-pill="unpin"');
  });

  it("19–20) no Supabase writes; no permanent chat controls", () => {
    expect(sheet).not.toMatch(/supabase/i);
    expect(page).not.toMatch(/data-dm-message-text-size-control/);
    expect(page).not.toContain("setInterval");
  });
});

describe("M7.3C apply sizes from picker path", () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.style.removeProperty(DM_BUBBLE_FONT_SIZE_CSS_VAR);
  });

  it("8–12) Small/Medium/Large apply CSS var and persist", () => {
    applyDmMessageTextSize("small");
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("13px");
    expect(localStorage.getItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY)).toBe("small");

    applyDmMessageTextSize("medium");
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("14px");

    applyDmMessageTextSize("large");
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("17px");
    expect(localStorage.getItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY)).toBe("large");
  });
});
