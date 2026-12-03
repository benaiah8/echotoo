/**
 * M6.5A — Compact pinned header helpers + source wiring (no live auth).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GroupMessagePinRow, MessageRow } from "../../api/services/messaging";
import {
  buildOptimisticGroupPinRow,
  mergePinnedMessageRows,
  pinPreviewFieldsFromMessage,
  pinPreviewPrimaryLine,
  removePinnedMessageRow,
} from "./groupMessagePins";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

const basePin = (over: Partial<GroupMessagePinRow> = {}): GroupMessagePinRow => ({
  conversation_id: "c1",
  message_id: "m1",
  pinned_by: "u1",
  pinned_at: "2026-01-02T00:00:00.000Z",
  sender_user_id: "u2",
  created_at: "2026-01-01T00:00:00.000Z",
  edited_at: null,
  message_kind: "text",
  reply_to_message_id: null,
  preview_text: "Hello pin",
  preview_label: null,
  ...over,
});

describe("M6.5A pin preview lines", () => {
  it("7) text preview rendered safely", () => {
    expect(pinPreviewPrimaryLine(basePin())).toBe("Hello pin");
  });

  it("8–9) image / expired photo labels", () => {
    expect(
      pinPreviewPrimaryLine(
        basePin({
          message_kind: "image",
          preview_text: null,
          preview_label: "Photo",
        })
      )
    ).toBe("Photo");
    expect(
      pinPreviewPrimaryLine(
        basePin({
          message_kind: "image",
          preview_text: null,
          preview_label: "Photo expired",
        })
      )
    ).toBe("Photo expired");
    expect(
      pinPreviewFieldsFromMessage({
        message_kind: "image",
        body: "",
        image_expired_at: "2026-01-01T00:00:00.000Z",
        image_expires_at: null,
      }).preview_label
    ).toBe("Photo expired");
  });

  it("10) shared-post label displayed", () => {
    expect(
      pinPreviewPrimaryLine(
        basePin({
          message_kind: "shared_post",
          preview_text: null,
          preview_label: "Shared post",
        })
      )
    ).toBe("Shared post");
  });

  it("15) never invents Storage paths", () => {
    const line = pinPreviewPrimaryLine(
      basePin({
        message_kind: "image",
        preview_text: null,
        preview_label: "Photo",
      })
    );
    expect(line).not.toMatch(/object_path|http|signed/i);
  });
});

describe("M6.5A pin list merge", () => {
  it("5–6) newest first and max five", () => {
    let rows: GroupMessagePinRow[] = [];
    for (let i = 1; i <= 6; i++) {
      rows = mergePinnedMessageRows(
        rows,
        basePin({
          message_id: `m${i}`,
          pinned_at: `2026-01-0${i}T00:00:00.000Z`,
          preview_text: `t${i}`,
        })
      );
    }
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.message_id)).toEqual([
      "m6",
      "m5",
      "m4",
      "m3",
      "m2",
    ]);
  });

  it("11–12) pin merge / unpin remove", () => {
    const msg = {
      id: "m9",
      conversation_id: "c1",
      sender_user_id: "u2",
      body: "Pinned body",
      client_message_id: "cid",
      created_at: "2026-01-01T00:00:00.000Z",
      message_kind: "text",
      reference_type: null,
      reference_id: null,
      reference_snapshot: null,
    } as MessageRow;
    const optimistic = buildOptimisticGroupPinRow(msg, {
      conversation_id: "c1",
      message_id: "m9",
      pinned_by: "u1",
      pinned_at: "2026-02-01T00:00:00.000Z",
      already_pinned: false,
      pin_count: 1,
    });
    expect(optimistic?.preview_text).toBe("Pinned body");
    const merged = mergePinnedMessageRows([], optimistic!);
    expect(merged).toHaveLength(1);
    expect(removePinnedMessageRow(merged, "m9")).toHaveLength(0);
  });
});

describe("M6.5A strip + page source", () => {
  const strip = read("src/components/messages/DmGroupPinnedMessagesStrip.tsx");
  const page = read("src/pages/messages/DirectMessagePage.tsx");

  it("1–3) zero pins hide; count strip; DM never mounts strip alone", () => {
    expect(strip).toContain("if (pins.length === 0) return null");
    expect(strip).toContain("Pinned · {count}");
    expect(page).toContain("isGroup && !membershipInactive && groupPins.length > 0");
    expect(page).toContain("DmGroupPinnedMessagesStrip");
  });

  it("4) expand/collapse controls", () => {
    expect(strip).toContain("aria-expanded={expanded}");
    expect(strip).toContain("onToggleExpand");
    expect(strip).toContain("onCollapse");
    expect(strip).toContain("Collapse pinned messages");
  });

  it("13–14) clear on switch / inactive", () => {
    expect(page).toContain("setGroupPins([])");
    expect(page).toContain("setGroupPinsExpanded(false)");
    expect(page).toContain("pinListGenRef.current !== gen");
  });

  it("16) no polling or pin Realtime", () => {
    expect(page).not.toMatch(/setInterval\s*\([\s\S]{0,80}listGroupMessagePins/);
    expect(page).not.toMatch(/conversation_message_pins/);
    expect(strip).not.toMatch(/object_path|signed_url/i);
  });

  it("17) message actions still wired", () => {
    expect(page).toContain("canPin={messageActionsCanPin}");
    expect(page).toContain("canUnpin={messageActionsCanUnpin}");
    expect(page).toContain("DmMessageActionsSheet");
  });

  it("stores full pin metadata not only ids", () => {
    expect(page).toContain("useState<GroupMessagePinRow[]>([])");
    expect(page).toContain("setGroupPins(data.pins.slice(0, 5))");
    expect(page).toContain("buildOptimisticGroupPinRow");
  });
});
