/**
 * M3.4 / M3.4.1 — message actions + quote display contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("DirectMessagePage message actions + quotes (M3.4.1)", () => {
  const page = read("src/pages/messages/DirectMessagePage.tsx");
  const sheet = read("src/components/messages/DmMessageActionsSheet.tsx");
  const target = read("src/components/messages/DmMessageActionTarget.tsx");
  const quote = read("src/components/messages/DmReplyQuote.tsx");
  const longPress = read("src/hooks/useLongPressActions.ts");
  const reply = read("src/lib/messages/messageReply.ts");
  const position = read("src/lib/messages/dmMessageActionMenuPosition.ts");

  it("opens a compact floating menu with separate Reply/Copy pills", () => {
    expect(page).toContain("DmMessageActionsSheet");
    expect(page).toContain("openMessageActions");
    expect(page).toContain("anchorRect");
    expect(sheet).toContain("data-dm-message-actions-floating");
    expect(sheet).toContain("placeMessageActionMenu");
    expect(sheet).toContain("buildMessageActionUsableViewport");
    expect(sheet).toContain("getObstructionTop");
    expect(sheet).toContain("visualViewport");
    expect(sheet).toContain("estimateMessageActionMenuHeight");
    expect(sheet).toContain('data-dm-message-action-pill="reply"');
    expect(sheet).toContain('data-dm-message-action-pill="copy"');
    expect(sheet).toContain("glassActionSheetPillClass");
    expect(sheet).toContain("flex flex-col gap-1.5");
    expect(sheet).not.toContain("glassPeoplePanelClass");
    expect(sheet).not.toContain("backdrop-blur-[18px]");
    expect(sheet).not.toContain("useOverlayBackgroundScrollLock");
    expect(page).toContain("getMessageActionObstructionTop");
    expect(page).toContain("bottomChromeOuterRef");
    expect(page).not.toMatch(/from ["'].*BottomDrawer["']/);
    expect(position).toContain("usableBottom");
    expect(position).toContain("obstructionTop");
  });

  it("does not paint an amber selection outline on the message row", () => {
    expect(page).not.toContain("ring-2 ring-amber-400/55");
    expect(page).not.toContain("messageActions?.message.id === m.id");
    expect(page).toContain("isScrollFlash");
  });

  it("hides incoming avatars in 1:1 DMs while keeping group avatars", () => {
    expect(page).toContain("!mine && isGroup ? (");
    expect(page).toContain(
      "Group only: incoming avatars. 1:1 DM uses header avatar."
    );
    expect(page).toContain('isGroup\n                                    ? "pl-[calc(44px+0.375rem)] text-left"');
  });

  it("uses long-press with move cancel + context menu for DM/group", () => {
    expect(page).toContain("DmMessageActionTarget");
    expect(target).toContain("useLongPressActions");
    expect(longPress).toContain("moveThresholdPx");
    expect(longPress).toContain("onContextMenu");
    expect(page).toContain("messageSupportsReplyActions");
  });

  it("Reply sets replyTarget and keeps production/Vitest gate OFF", () => {
    expect(page).toContain("beginReplyToMessage(messageActions.message)");
    expect(page).toContain("closeMessageActions()");
    expect(reply).toContain('import.meta.env.DEV === true');
    expect(reply).toContain('import.meta.env.MODE === "development"');
    expect(page).toContain("Replies aren’t available yet.");
    expect(page).toContain("MESSAGE_REPLY_SEND_ENABLED");
  });

  it("refines DM vs group reply composer preview without thick amber accent", () => {
    expect(page).toContain("DmComposerReplyPreview");
    expect(page).toContain("showSender={isGroup}");
    const preview = read("src/components/messages/DmComposerReplyPreview.tsx");
    expect(preview).toContain("data-dm-reply-preview");
    expect(preview).toContain("data-dm-reply-preview-shape");
    expect(preview).toContain("rounded-full");
    expect(preview).toContain("rounded-2xl");
    expect(preview).toContain("replyComposerPreviewShapeFromMetrics");
    expect(preview).toContain("target.senderLabel");
    expect(preview).not.toContain("w-[3px]");
    expect(preview).not.toContain("from-amber-400/90 via-amber-500/80");
    expect(preview).not.toContain("border-amber-500/35");
    // In-bubble quotes keep their own accent; composer preview does not.
    expect(quote).toContain("border-l-[3px]");
  });

  it("renders server snapshot quotes and scroll-to-loaded parent only", () => {
    expect(page).toContain("DmReplyQuote");
    expect(page).toContain("data-dm-message-id");
    expect(page).toContain("scrollToLoadedMessage");
    expect(page).toContain("activateReplyQuote");
    expect(page).toContain('toast("Original not loaded"');
    expect(page).toContain("Original unavailable");
    expect(quote).toContain("replyQuoteSecondaryFromSnapshot");
    const activateStart = page.indexOf("const activateReplyQuote");
    const activateEnd = page.indexOf(
      "highlightClearTimerRef.current",
      activateStart + 10
    );
    const activate = page.slice(activateStart, activateEnd);
    expect(activate).toContain("findLoadedReplyParent");
    expect(activate).not.toContain("listMessages");
    expect(activate).not.toContain("supabase");
  });

  it("dismisses floating menu via Escape / scroll / Back and blocks multi-menu", () => {
    expect(sheet).toContain('e.key === "Escape"');
    expect(sheet).toContain('scrollParent.addEventListener("scroll"');
    expect(page).toContain("if (messageActions)");
    expect(page).toContain("setMessageActions(null)");
    expect(page).toContain("disabled={!!messageActions || membershipInactive}");
  });

  it("preserves M2 Enter newline and M1-0 reconcile helpers", () => {
    expect(page).toContain("Never send from the keyboard — Send button only");
    expect(page).toContain("shouldSkipFocusNewestReconcile");
    expect(page).toContain("newestListSyncOkRef");
  });

  it("skips Reply actions on match_context cards", () => {
    expect(reply).toContain(
      'return kind === "text" || kind === "image" || kind === "shared_post"'
    );
    expect(page).toContain("canMessageActions ? (");
  });
});
