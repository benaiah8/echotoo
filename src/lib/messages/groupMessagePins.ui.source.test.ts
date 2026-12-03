/**
 * M6.4A — Source/UI wiring for Pin/Unpin actions (no live auth runtime).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("M6.4A DmMessageActionsSheet Pin/Unpin", () => {
  const sheet = read("src/components/messages/DmMessageActionsSheet.tsx");

  it("1–2) exposes Pin and Unpin pills", () => {
    expect(sheet).toContain('data-dm-message-action-pill="pin"');
    expect(sheet).toContain('data-dm-message-action-pill="unpin"');
    expect(sheet).toContain("canPin");
    expect(sheet).toContain("canUnpin");
    expect(sheet).toContain("pinBusy");
  });

  it("15) preserves Reply / Copy / Edit", () => {
    expect(sheet).toContain('data-dm-message-action-pill="reply"');
    expect(sheet).toContain('data-dm-message-action-pill="copy"');
    expect(sheet).toContain('data-dm-message-action-pill="edit"');
  });

  it("12) disables pin actions while busy", () => {
    expect(sheet).toContain("disabled={pinBusy}");
  });
});

describe("M6.4A DirectMessagePage pin lifecycle", () => {
  const page = read("src/pages/messages/DirectMessagePage.tsx");

  it("wires list/pin/unpin RPCs and eligibility", () => {
    expect(page).toContain("listGroupMessagePins");
    expect(page).toContain("pinGroupMessage");
    expect(page).toContain("unpinGroupMessage");
    expect(page).toContain("canShowMessagePinAction");
    expect(page).toContain("groupPinUserFacingError");
    expect(page).toContain("messageActionsCanPin");
    expect(page).toContain("messageActionsCanUnpin");
    expect(page).toContain("handlePinMessage");
    expect(page).toContain("handleUnpinMessage");
  });

  it("3–5) admin + group + active membership gates", () => {
    expect(page).toContain("isGroupAdmin");
    expect(page).toContain("membershipInactive");
    expect(page).toContain("canShowMessagePinAction({");
  });

  it("8–10) success updates pin rows; errors toast without false pin", () => {
    expect(page).toContain("setGroupPins");
    expect(page).toContain("mergePinnedMessageRows");
    expect(page).toContain("removePinnedMessageRow");
    expect(page).toContain("toast.error(groupPinUserFacingError(error))");
    expect(page).toContain('toast.success(data.already_pinned ? "Already pinned" : "Pinned"');
  });

  it("12) duplicate tap prevention via busy ref", () => {
    expect(page).toContain("pinActionBusyRef");
    expect(page).toContain("if (!conversationId || !messageActions || pinActionBusyRef.current) return");
  });

  it("13) chat switch / gen ignores stale results", () => {
    expect(page).toContain("pinListGenRef");
    expect(page).toContain("pinListGenRef.current !== gen");
    expect(page).toContain("setGroupPins([])");
  });

  it("17) no polling or global pin subscriptions", () => {
    expect(page).not.toMatch(/setInterval\s*\([\s\S]{0,80}listGroupMessagePins/);
    expect(page).not.toMatch(/channel\([\s\S]{0,60}conversation_message_pins/);
    expect(page).not.toMatch(/postgres_changes[\s\S]{0,80}conversation_message_pins/);
  });

  it("does not fetch pins for DMs", () => {
    expect(page).toContain("if (!isGroup || !conversationId || membershipInactive || loading)");
    expect(page).toContain("listGroupMessagePins(id)");
  });

  it("15) Reply/Edit gates unchanged", () => {
    expect(page).toContain("MESSAGE_REPLY_SEND_ENABLED");
    expect(page).toContain("MESSAGE_EDIT_BACKEND_UNAVAILABLE");
    expect(page).toContain("canShowMessageEditAction");
    expect(page).toContain("beginReplyToMessage");
  });
});

describe("M6.4A menu height estimator source", () => {
  it("16) includes pin row in height estimate", () => {
    const src = read("src/lib/messages/dmMessageActionMenuPosition.ts");
    expect(src).toContain("canPin?: boolean");
    expect(src).toContain("canUnpin?: boolean");
    expect(src).toContain(
      "const pinRow = input.canPin || input.canUnpin ? 1 : 0"
    );
  });
});
