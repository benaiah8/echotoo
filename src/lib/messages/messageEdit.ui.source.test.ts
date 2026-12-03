/**
 * M4.4 — Edit Message UI source contracts (menu, composer, Save gate).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MessageRow } from "../../api/services/messaging";
import {
  MESSAGE_EDIT_ENABLED,
  canShowMessageEditAction,
  messageShowsEditedMarker,
  messageSupportsEditActions,
} from "./messageEdit";
import { MESSAGE_REPLY_SEND_ENABLED } from "./messageReply";
import { applyMessageEditToList } from "../dmMessageMerge";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function msg(
  partial: Partial<MessageRow> &
    Pick<MessageRow, "id" | "sender_user_id" | "message_kind">
): MessageRow {
  return {
    conversation_id: "c1",
    body: "hello",
    client_message_id: `cid-${partial.id}`,
    created_at: "2026-01-01T00:00:00Z",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
    ...partial,
  };
}

describe("M4.4 edit eligibility", () => {
  it("shows Edit only for own text messages", () => {
    expect(
      canShowMessageEditAction(
        msg({ id: "1", sender_user_id: "me", message_kind: "text" }),
        "me"
      )
    ).toBe(true);
    expect(
      canShowMessageEditAction(
        msg({ id: "1", sender_user_id: "other", message_kind: "text" }),
        "me"
      )
    ).toBe(false);
  });

  it("hides Edit for images, shared posts, and match_context", () => {
    expect(messageSupportsEditActions("image")).toBe(false);
    expect(messageSupportsEditActions("shared_post")).toBe(false);
    expect(messageSupportsEditActions("match_context")).toBe(false);
    expect(
      canShowMessageEditAction(
        msg({ id: "1", sender_user_id: "me", message_kind: "image" }),
        "me"
      )
    ).toBe(false);
  });

  it("uses DEV-only gate (Vitest OFF; production expression not hard-true)", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(MESSAGE_EDIT_ENABLED).toBe(false);
    expect(typeof MESSAGE_REPLY_SEND_ENABLED).toBe("boolean");
    const gateSrc = read("src/lib/messages/messageEdit.ts");
    expect(gateSrc).toContain("import.meta.env.DEV === true");
    expect(gateSrc).toContain('import.meta.env.MODE === "development"');
  });
});

describe("M4.4 action sheet + page wiring", () => {
  const sheet = () =>
    read("src/components/messages/DmMessageActionsSheet.tsx");
  const page = () => read("src/pages/messages/DirectMessagePage.tsx");
  const preview = () =>
    read("src/components/messages/DmComposerEditPreview.tsx");

  it("keeps Reply and Copy and adds Edit pill", () => {
    const src = sheet();
    expect(src).toContain('data-dm-message-action-pill="reply"');
    expect(src).toContain('data-dm-message-action-pill="copy"');
    expect(src).toContain('data-dm-message-action-pill="edit"');
    expect(src).toContain("canEdit");
    expect(src).toContain("onEdit");
    expect(src).toContain("estimateMessageActionMenuHeight({");
    expect(src).toContain("canCopy");
    expect(src).toContain("canEdit");
    expect(src).toContain("canPin");
    expect(src).toContain("canUnpin");
    expect(src).toContain("canTextSize");
  });

  it("page wires canEdit for own text and beginEditMessage", () => {
    const src = page();
    expect(src).toContain("canShowMessageEditAction");
    expect(src).toContain("beginEditMessage");
    expect(src).toContain("onEdit={() =>");
    expect(src).toContain("DmComposerEditPreview");
    expect(src).toContain("saveEditMessage");
    expect(src).toContain("cancelEditMessage");
  });

  it("composer edit mode is mutually exclusive with Reply", () => {
    const src = page();
    expect(src).toContain("Mutual exclusion with Reply");
    expect(src).toContain("Mutual exclusion with Edit");
    expect(src).toContain("editTarget ? (");
    expect(src).toContain("DmComposerEditPreview");
    expect(src).toContain("DmComposerReplyPreview");
  });

  it("Enter stays newline; Save never uses sendMessage while editing", () => {
    const src = page();
    expect(src).toContain("Never send from the keyboard");
    expect(src).toContain("if (editTargetRef.current) return;");
    expect(src).toContain('data-dm-composer-primary={editTarget ? "save" : "send"}');
    expect(src).toContain("updateMessage(active.messageId, body)");
    expect(src).not.toMatch(
      /saveEditMessage[\s\S]{0,800}sendMessage\(/
    );
  });

  it("Cancel restores draftBeforeEditRef; conversation switch clears edit", () => {
    const src = page();
    expect(src).toContain("draftBeforeEditRef");
    expect(src).toContain("setDraft(restored ?? \"\")");
    expect(src).toContain("setEditTarget(null)");
    // Conversation bootstrap exits edit mode and restores the unsent draft.
    expect(src).toContain("Exit edit mode safely on conversation switch");
    expect(src).toMatch(
      /if \(editTargetRef\.current\) \{[\s\S]{0,200}setEditTarget\(null\)/
    );
  });

  it("gated Save preserves edit state and shows unavailable copy", () => {
    const src = page();
    expect(src).toContain("Editing isn’t available yet.");
    expect(src).toContain("MESSAGE_EDIT_BACKEND_UNAVAILABLE");
    expect(src).toContain("Preserve edit target");
  });

  it("edit preview exposes Cancel control", () => {
    const src = preview();
    expect(src).toContain("Editing message");
    expect(src).toContain('aria-label="Cancel editing"');
    expect(src).toContain("data-dm-edit-cancel");
  });

  it("edited marker renders near timestamp", () => {
    const src = page();
    expect(src).toContain("messageShowsEditedMarker");
    expect(src).toContain("data-dm-message-edited");
    expect(src).toContain("· edited");
  });

  it("hides photo control while editing; image send path remains outside edit", () => {
    const src = page();
    expect(src).toContain("editTarget ? \"hidden\"");
    expect(src).toContain("handlePickPhoto");
    expect(src).toContain("runPhotoSend");
  });

  it("duplicate Save guarded by editBusyRef", () => {
    const src = page();
    expect(src).toContain("editBusyRef.current");
    expect(src).toContain("if (editBusyRef.current || editSaving) return;");
  });
});

describe("M4.4 successful future Save patches by id", () => {
  it("applyMessageEditToList updates body/edited_at in place", () => {
    const list = [
      msg({
        id: "1",
        sender_user_id: "me",
        message_kind: "text",
        body: "old",
      }),
      msg({
        id: "2",
        sender_user_id: "me",
        message_kind: "text",
        body: "tip",
      }),
    ];
    const { messages, patched } = applyMessageEditToList(list, {
      ...list[0],
      body: "new",
      edited_at: "2026-01-02T00:00:00Z",
    });
    expect(patched).toBe(true);
    expect(messages.map((m) => m.id)).toEqual(["1", "2"]);
    expect(messages[0].body).toBe("new");
    expect(messages[0].edited_at).toBe("2026-01-02T00:00:00Z");
  });

  it("messageShowsEditedMarker requires non-empty edited_at", () => {
    expect(messageShowsEditedMarker({ edited_at: null })).toBe(false);
    expect(messageShowsEditedMarker({ edited_at: "  " })).toBe(false);
    expect(
      messageShowsEditedMarker({ edited_at: "2026-01-02T00:00:00Z" })
    ).toBe(true);
  });
});
