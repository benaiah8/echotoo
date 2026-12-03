/**
 * M6.5B.2 / M6.5B.4 — Loaded pin jump + unloaded window wiring (no browser/device nav proof).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isPinnedMessageLoaded,
  PIN_MESSAGE_NOT_LOADED_COPY,
} from "./groupMessagePins";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("M6.5B.2 isPinnedMessageLoaded", () => {
  it("1) detects loaded pin targets", () => {
    expect(
      isPinnedMessageLoaded([{ id: "a" }, { id: "b" }], "b")
    ).toBe(true);
  });

  it("4) unloaded pin is false", () => {
    expect(isPinnedMessageLoaded([{ id: "a" }], "missing")).toBe(false);
    expect(isPinnedMessageLoaded([], "a")).toBe(false);
    expect(isPinnedMessageLoaded([{ id: "a" }], "  ")).toBe(false);
  });
});

describe("M6.5B.2 / M6.5B.4 strip + page source", () => {
  const strip = read("src/components/messages/DmGroupPinnedMessagesStrip.tsx");
  const page = read("src/pages/messages/DirectMessagePage.tsx");

  it("makes pin previews tappable for all members", () => {
    expect(strip).toContain("onSelectPin");
    expect(strip).toContain("data-dm-group-pin-jump");
    expect(strip).toContain("aria-label={`Go to pinned message:");
    expect(page).toContain("onSelectPin={handleSelectPinnedMessage}");
  });

  it("1–3) loaded jump: free stickiness, scroll, highlight, collapse", () => {
    expect(page).toContain("handleSelectPinnedMessage");
    expect(page).toContain("setGroupPinsExpanded(false)");
    expect(page).toContain('setStickiness("free")');
    expect(page).toContain("scrollToLoadedMessage(messageId)");
    // scrollToLoadedMessage owns highlight
    expect(page).toContain("flashHighlightMessage(id)");
  });

  it("4–6) unloaded uses window RPC; no Load older loop", () => {
    expect(PIN_MESSAGE_NOT_LOADED_COPY).toBe(
      "Original message isn't loaded yet."
    );
    const handlerStart = page.indexOf("const handleSelectPinnedMessage");
    const handlerEnd = page.indexOf(
      "// M6.5B.4: scroll/highlight after the anchored window commits"
    );
    expect(handlerStart).toBeGreaterThan(-1);
    expect(handlerEnd).toBeGreaterThan(handlerStart);
    const body = page.slice(handlerStart, handlerEnd);
    expect(body).toContain("getConversationMessageWindow");
    expect(body).not.toContain("handleLoadOlder");
    expect(body).not.toContain("listMessages(");
    expect(body).not.toContain("listGroupMessagePins");
    // Loaded-path DOM miss still uses the not-loaded copy.
    expect(body).toContain("PIN_MESSAGE_NOT_LOADED_COPY");
  });

  it("7) ignores cross-conversation / inactive taps", () => {
    const handlerStart = page.indexOf("const handleSelectPinnedMessage");
    const handlerEnd = page.indexOf(
      "// M6.5B.4: scroll/highlight after the anchored window commits"
    );
    const body = page.slice(handlerStart, handlerEnd);
    expect(body).toContain("pin.conversation_id !== conversationId");
    expect(body).toContain("membershipInactive");
    expect(body).toContain("!isGroup");
  });

  it("8–10) DM unchanged; Pin/Unpin still wired; members can navigate", () => {
    expect(page).toContain("isGroup && !membershipInactive && groupPins.length > 0");
    expect(page).toContain("canPin={messageActionsCanPin}");
    expect(page).toContain("canUnpin={messageActionsCanUnpin}");
    expect(page).not.toMatch(/isGroupAdmin[\s\S]{0,40}handleSelectPinnedMessage/);
  });
});
