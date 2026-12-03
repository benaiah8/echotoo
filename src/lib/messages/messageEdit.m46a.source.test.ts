/**
 * M4.6A — Local DEV edit activation source contracts (DM + group share page).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MESSAGE_EDIT_ENABLED } from "./messageEdit";
import { MESSAGE_REPLY_SEND_ENABLED } from "./messageReply";
import { applyMessageEditToList } from "../dmMessageMerge";
import type { MessageRow } from "../../api/services/messaging";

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

describe("M4.6A gate activation", () => {
  it("1–3) DEV expression ON locally; Vitest/production hard-false absent", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(MESSAGE_EDIT_ENABLED).toBe(false); // Vitest
    const src = read("src/lib/messages/messageEdit.ts");
    expect(src).toContain(
      'import.meta.env.DEV === true && import.meta.env.MODE === "development"'
    );
    // Same pattern as Reply; Reply gate file unchanged in spirit.
    expect(typeof MESSAGE_REPLY_SEND_ENABLED).toBe("boolean");
    const reply = read("src/lib/messages/messageReply.ts");
    expect(reply).toContain(
      'import.meta.env.DEV === true && import.meta.env.MODE === "development"'
    );
  });
});

describe("M4.6A Save / Cancel / patch contracts on DirectMessagePage", () => {
  const page = () => read("src/pages/messages/DirectMessagePage.tsx");

  it("4–5) DM and group Save go through updateMessage (shared page)", () => {
    const src = page();
    expect(src).toContain("updateMessage(active.messageId, body)");
    expect(src).toContain("saveEditMessage");
    expect(src).toContain("beginEditMessage");
    expect(src).toContain("canShowMessageEditAction");
    // Shared DirectMessagePage for DM + group.
    expect(src).toMatch(/isGroup/);
  });

  it("6) Failed Save preserves edit target and text", () => {
    const src = page();
    expect(src).toContain("Preserve edit target + composer text");
    expect(src).toContain("MESSAGE_EDIT_BACKEND_UNAVAILABLE");
  });

  it("7) Cancel restores draftBeforeEditRef", () => {
    const src = page();
    expect(src).toContain("draftBeforeEditRef");
    expect(src).toContain("setDraft(restored ?? \"\")");
    expect(src).toContain("cancelEditMessage");
  });

  it("8) Edited indicator near timestamp", () => {
    const src = page();
    expect(src).toContain("messageShowsEditedMarker");
    expect(src).toContain("data-dm-message-edited");
    expect(src).toContain("· edited");
  });

  it("10) Save never falls back to sendMessage; Enter stays newline", () => {
    const src = page();
    expect(src).toContain("if (editTargetRef.current) return;");
    expect(src).toContain("Never send from the keyboard");
    expect(src).not.toMatch(/saveEditMessage[\s\S]{0,800}sendMessage\(/);
  });

  it("11–12) Reply and ordinary Send paths remain", () => {
    const src = page();
    expect(src).toContain("beginReplyToMessage");
    expect(src).toContain("DmComposerReplyPreview");
    expect(src).toContain("handleSend");
    expect(src).toContain("runTextSend");
  });
});

describe("M4.6A Realtime/cache patch by ID", () => {
  it("9) applyMessageEditToList patches body/edited_at without reordering", () => {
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

  it("Realtime UPDATE handler still patches via applyMessageEditToList", () => {
    const page = read("src/pages/messages/DirectMessagePage.tsx");
    expect(page).toContain("applyMessageEditToList");
    expect(page).toContain("handleRealtimeUpdate");
    const hook = read("src/hooks/useDirectConversationRealtime.ts");
    expect(hook).toMatch(/UPDATE|event:\s*["']UPDATE["']/i);
  });
});
