/**
 * M6.4A — Group pin eligibility + error mapping (no live RPC).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  canShowMessagePinAction,
  groupPinUserFacingError,
  messageSupportsPinActions,
} from "./groupMessagePins";

vi.mock("../supabaseClient", () => ({
  supabase: { rpc: vi.fn() },
}));

import { supabase } from "../supabaseClient";
import {
  listGroupMessagePins,
  pinGroupMessage,
  unpinGroupMessage,
} from "../../api/services/messaging";

describe("M6.4A messageSupportsPinActions", () => {
  it("7) text/image/shared_post eligible; match_context excluded", () => {
    expect(messageSupportsPinActions("text")).toBe(true);
    expect(messageSupportsPinActions("image")).toBe(true);
    expect(messageSupportsPinActions("shared_post")).toBe(true);
    expect(messageSupportsPinActions("match_context")).toBe(false);
  });
});

describe("M6.4A canShowMessagePinAction", () => {
  const msg = { message_kind: "text" as const };

  it("1) group admin sees Pin eligibility", () => {
    expect(
      canShowMessagePinAction({
        isGroup: true,
        isGroupAdmin: true,
        membershipInactive: false,
        message: msg,
      })
    ).toBe(true);
  });

  it("3) regular member sees neither", () => {
    expect(
      canShowMessagePinAction({
        isGroup: true,
        isGroupAdmin: false,
        membershipInactive: false,
        message: msg,
      })
    ).toBe(false);
  });

  it("4) DM shows neither", () => {
    expect(
      canShowMessagePinAction({
        isGroup: false,
        isGroupAdmin: true,
        membershipInactive: false,
        message: msg,
      })
    ).toBe(false);
  });

  it("5) inactive/dissolved group shows neither", () => {
    expect(
      canShowMessagePinAction({
        isGroup: true,
        isGroupAdmin: true,
        membershipInactive: true,
        message: msg,
      })
    ).toBe(false);
  });

  it("6) match_context cannot be pinned", () => {
    expect(
      canShowMessagePinAction({
        isGroup: true,
        isGroupAdmin: true,
        membershipInactive: false,
        message: { message_kind: "match_context" },
      })
    ).toBe(false);
  });
});

describe("M6.4A groupPinUserFacingError", () => {
  it("11) maps five-pin limit", () => {
    expect(groupPinUserFacingError({ message: "PIN_LIMIT_REACHED" })).toBe(
      "You can pin up to 5 messages."
    );
  });

  it("maps admin / dissolved / not found", () => {
    expect(
      groupPinUserFacingError({ message: "Admin access required" })
    ).toContain("admins");
    expect(
      groupPinUserFacingError({ message: "Group has been deleted" })
    ).toContain("deleted");
    expect(
      groupPinUserFacingError({ message: "Message not found" })
    ).toContain("not found");
  });
});

describe("M6.4A pin RPC wrappers", () => {
  beforeEach(() => {
    vi.mocked(supabase.rpc).mockReset();
  });

  it("14) uses RPCs only — no table writes", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversation_id: "c1",
        message_id: "m1",
        pinned_by: "u1",
        pinned_at: "2026-01-01T00:00:00.000Z",
        already_pinned: false,
        pin_count: 1,
      },
      error: null,
    } as never);

    await pinGroupMessage("c1", "m1");
    expect(supabase.rpc).toHaveBeenCalledWith("pin_group_message", {
      p_conversation_id: "c1",
      p_message_id: "m1",
    });
    expect(supabase.rpc).not.toHaveBeenCalledWith(
      expect.stringMatching(/from|insert|update|delete/i),
      expect.anything()
    );

    const messagingSrc = readFileSync(
      join(process.cwd(), "src/api/services/messaging.ts"),
      "utf8"
    );
    const pinSection = messagingSrc.slice(
      messagingSrc.indexOf("export async function pinGroupMessage"),
      messagingSrc.indexOf("export async function sendSharedPostMessage")
    );
    expect(pinSection).not.toMatch(/\.from\(/);
    expect(pinSection).not.toMatch(/conversation_message_pins/);
  });

  it("8) successful pin returns typed state fields", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversation_id: "c1",
        message_id: "m1",
        pinned_by: "u1",
        pinned_at: "2026-01-01T00:00:00.000Z",
        already_pinned: false,
        pin_count: 2,
      },
      error: null,
    } as never);
    const { data, error } = await pinGroupMessage("c1", "m1");
    expect(error).toBeNull();
    expect(data?.message_id).toBe("m1");
    expect(data?.pin_count).toBe(2);
  });

  it("9) successful unpin returns typed fields", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversation_id: "c1",
        message_id: "m1",
        unpinned: true,
        pin_count: 0,
      },
      error: null,
    } as never);
    const { data, error } = await unpinGroupMessage("c1", "m1");
    expect(error).toBeNull();
    expect(data?.unpinned).toBe(true);
  });

  it("10) RPC error preserves null data", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: null,
      error: { message: "PIN_LIMIT_REACHED" },
    } as never);
    const { data, error } = await pinGroupMessage("c1", "m1");
    expect(data).toBeNull();
    expect(rpcLike(error)).toContain("PIN_LIMIT_REACHED");
  });

  it("parses list pins without Storage paths", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversation_id: "c1",
        pins: [
          {
            conversation_id: "c1",
            message_id: "m1",
            pinned_by: "u1",
            pinned_at: "2026-01-01T00:00:00.000Z",
            sender_user_id: "u2",
            created_at: "2026-01-01T00:00:00.000Z",
            edited_at: null,
            message_kind: "image",
            reply_to_message_id: null,
            preview_text: null,
            preview_label: "Photo",
          },
        ],
      },
      error: null,
    } as never);
    const { data, error } = await listGroupMessagePins("c1");
    expect(error).toBeNull();
    expect(data?.pins).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain("object_path");
  });
});

function rpcLike(error: unknown): string {
  if (typeof (error as { message?: string })?.message === "string") {
    return (error as { message: string }).message;
  }
  return "";
}
