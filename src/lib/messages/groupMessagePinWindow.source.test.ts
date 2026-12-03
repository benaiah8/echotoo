/**
 * M6.5B.4 — Source wiring for bounded pin-window navigation (no live device QA).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("M6.5B.4 DirectMessagePage pin window wiring", () => {
  const page = read("src/pages/messages/DirectMessagePage.tsx");
  const messaging = read("src/api/services/messaging.ts");
  const helpers = read("src/lib/messages/groupMessagePinWindow.ts");

  it("1) loaded pin bypasses window RPC", () => {
    const handlerStart = page.indexOf("const handleSelectPinnedMessage");
    const handlerEnd = page.indexOf(
      "// M6.5B.4: scroll/highlight after the anchored window commits"
    );
    const body = page.slice(handlerStart, handlerEnd);
    expect(body).toContain("isPinnedMessageLoaded(messagesRef.current, messageId)");
    expect(body).toContain("scrollToLoadedMessage(messageId)");
    const loadedBranch = body.slice(
      0,
      body.indexOf("pinWindowLookupInFlightRef")
    );
    expect(loadedBranch).not.toContain("getConversationMessageWindow");
  });

  it("2) unloaded pin requests default 15/15", () => {
    expect(page).toContain("getConversationMessageWindow(");
    expect(page).toContain("PIN_MESSAGE_WINDOW_DEFAULT_LIMIT");
    expect(messaging).toContain("PIN_MESSAGE_WINDOW_DEFAULT_LIMIT = 15");
    expect(messaging).toContain('supabase.rpc(\n      "get_conversation_message_window"');
  });

  it("9–11) anchored window mode + back to latest; no disjoint merge", () => {
    expect(page).toContain("pinWindowMode");
    expect(page).toContain("latestTimelineSnapshotRef");
    expect(page).toContain("restoreLatestFromPinWindow");
    expect(page).toContain("data-dm-pin-window-back-to-latest");
    expect(page).toContain("validateAvailablePinMessageWindow");
    // Do not treat window has_older as Load older keyset.
    const loadOlderStart = page.indexOf("const handleLoadOlder");
    const loadOlderEnd = page.indexOf("const trimmedDraft");
    const loadOlder = page.slice(loadOlderStart, loadOlderEnd);
    expect(loadOlder).toContain("pinWindowModeRef.current");
    expect(page).toContain('PIN_MESSAGE_WINDOW_BACK_TO_LATEST_COPY');
    // M8.2C — restore soft-reconciles newest after eager pin exit.
    const restoreStart = page.indexOf("const restoreLatestFromPinWindow");
    const restoreEnd = page.indexOf("const messagesRef", restoreStart);
    const restore = page.slice(
      restoreStart,
      restoreEnd > restoreStart ? restoreEnd : restoreStart + 2000
    );
    expect(restore).toContain("M8.2C");
    expect(restore).toContain('reconcileNewestRef.current?.({ force: false })');
    expect(restore).toContain("pinWindowModeRef.current = null");
  });

  it("12) realtime during anchored view does not append tip into window", () => {
    const insertStart = page.indexOf("const handleRealtimeInsert");
    const insertEnd = page.indexOf("const handleRealtimeUpdate");
    const insert = page.slice(insertStart, insertEnd);
    expect(insert).toContain("pinWindowModeRef.current");
    expect(insert).toContain("latestTimelineSnapshotRef");
    expect(insert).toContain("return;");
  });

  it("13) chat switch ignores stale lookup via generation bump", () => {
    expect(page).toContain("pinWindowLookupGenRef.current += 1");
    expect(page).toContain("pinWindowLookupGenRef.current !== gen");
    expect(page).toContain("setPinWindowMode(null)");
  });

  it("14) double taps single-flight", () => {
    expect(page).toContain("pinWindowLookupInFlightRef.current");
    expect(page).toContain(
      "if (pinWindowLookupInFlightRef.current) return;"
    );
  });

  it("16) unauthorized / unavailable fails closed without fabricating", () => {
    expect(page).toContain("groupPinWindowUserFacingError");
    expect(page).toContain("if (!data.available)");
    expect(helpers).toContain("pin_unavailable");
  });

  it("17) scroll/highlight after window commit", () => {
    expect(page).toContain("pendingPinJumpIdRef");
    expect(page).toContain("scrollToLoadedMessage(id)");
    expect(page).toContain('setStickiness("free")');
  });

  it("18–20) DM path unchanged; Reply/Edit/Image gates untouched; no new polling", () => {
    expect(page).toContain("!isGroup || membershipInactive");
    expect(page).toContain("MESSAGE_REPLY_SEND_ENABLED");
    expect(page).toContain("canShowMessageEditAction");
    expect(page).toContain("sendDirectImageMessage");
    expect(page).not.toMatch(/setInterval\s*\([\s\S]{0,80}getConversationMessageWindow/);
    expect(page).not.toMatch(/channel\([\s\S]{0,60}get_conversation_message_window/);
  });

  it("does not write pin windows into dmMessagesCache", () => {
    const handlerStart = page.indexOf("const handleSelectPinnedMessage");
    const handlerEnd = page.indexOf(
      "// M6.5B.4: scroll/highlight after the anchored window commits"
    );
    const body = page.slice(handlerStart, handlerEnd);
    expect(body).not.toContain("setDmMessagesCache");
  });

  it("RPC parses via parseMessageRow and never selects object_path", () => {
    const fnStart = messaging.indexOf(
      "export async function getConversationMessageWindow"
    );
    const fnEnd = messaging.indexOf(
      "export async function sendDuoComment",
      fnStart
    );
    const body = messaging.slice(fnStart, fnEnd);
    expect(body).toContain("parseMessageRow(row)");
    expect(body).not.toContain("object_path");
  });
});
