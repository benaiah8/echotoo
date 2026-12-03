/**
 * M4.3 / M4.6A — Edit feature gate + updateMessage contract (no live RPC).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    rpc: vi.fn(),
  },
}));

import { supabase } from "../../lib/supabaseClient";
import {
  parseMessageRow,
  parseRealtimeMessageRow,
  updateMessage,
} from "../../api/services/messaging";
import {
  MESSAGE_EDIT_BACKEND_UNAVAILABLE,
  MESSAGE_EDIT_ENABLED,
  assertMessageEditAllowed,
  isMessageEditEnabled,
} from "./messageEdit";
import { MESSAGE_REPLY_SEND_ENABLED } from "./messageReply";

describe("M4.6A MESSAGE_EDIT_ENABLED gate", () => {
  it("stays OFF under Vitest (MODE=test)", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(MESSAGE_EDIT_ENABLED).toBe(false);
    expect(isMessageEditEnabled()).toBe(false);
    expect(assertMessageEditAllowed()).toEqual({
      ok: false,
      code: MESSAGE_EDIT_BACKEND_UNAVAILABLE,
    });
  });

  it("uses the same DEV-only expression as Reply (source)", () => {
    const gateSrc = readFileSync(
      join(process.cwd(), "src/lib/messages/messageEdit.ts"),
      "utf8"
    );
    expect(gateSrc).toContain("import.meta.env.DEV === true");
    expect(gateSrc).toContain('import.meta.env.MODE === "development"');
    expect(gateSrc).not.toMatch(
      /MESSAGE_EDIT_ENABLED(?::\s*boolean)?\s*=\s*true\s*;/
    );
    expect(gateSrc).not.toMatch(
      /MESSAGE_EDIT_ENABLED(?::\s*boolean)?\s*=\s*false\s*;/
    );
  });

  it("does not change the Reply feature gate", () => {
    expect(typeof MESSAGE_REPLY_SEND_ENABLED).toBe("boolean");
    const replySrc = readFileSync(
      join(process.cwd(), "src/lib/messages/messageReply.ts"),
      "utf8"
    );
    expect(replySrc).toContain(
      "import.meta.env.DEV === true && import.meta.env.MODE === \"development\""
    );
  });
});

describe("M4.3 parse edited_at", () => {
  const base = {
    id: "m1",
    conversation_id: "c1",
    sender_user_id: "u1",
    body: "hello",
    client_message_id: "cid-1",
    created_at: "2026-01-01T00:00:00.000Z",
    message_kind: "text",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
  };

  it("parses old messages without edited_at", () => {
    const row = parseMessageRow(base);
    expect(row).not.toBeNull();
    expect(row!.edited_at).toBeNull();
    expect(row!.body).toBe("hello");
  });

  it("parses new messages with edited_at", () => {
    const row = parseMessageRow({
      ...base,
      edited_at: "2026-01-02T00:00:00.000Z",
    });
    expect(row?.edited_at).toBe("2026-01-02T00:00:00.000Z");
  });

  it("parses Realtime UPDATE payloads with edited_at", () => {
    const row = parseRealtimeMessageRow({
      ...base,
      edited_at: "2026-01-03T12:00:00.000Z",
      body: "edited",
    });
    expect(row?.body).toBe("edited");
    expect(row?.edited_at).toBe("2026-01-03T12:00:00.000Z");
  });

  it("preserves reply fields when edited_at is present", () => {
    const row = parseMessageRow({
      ...base,
      edited_at: "2026-01-02T00:00:00.000Z",
      reply_to_message_id: "parent-1",
      reply_snapshot: {
        v: 1,
        message_id: "parent-1",
        sender_user_id: "u2",
        message_kind: "text",
        body_excerpt: "quote",
      },
    });
    expect(row?.reply_to_message_id).toBe("parent-1");
    expect(row?.reply_snapshot?.body_excerpt).toBe("quote");
    expect(row?.edited_at).toBe("2026-01-02T00:00:00.000Z");
  });
});

describe("M4.6A updateMessage gated OFF in Vitest", () => {
  beforeEach(() => {
    vi.mocked(supabase.rpc).mockReset();
  });

  it("never invokes update_message RPC while gated OFF", async () => {
    const result = await updateMessage("m1", "new body");
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(result.data).toBeNull();
    expect(String(result.error)).toContain(MESSAGE_EDIT_BACKEND_UNAVAILABLE);
  });

  it("does not fall through to send_message", async () => {
    await updateMessage("m1", "new body");
    expect(supabase.rpc).not.toHaveBeenCalledWith(
      "send_message",
      expect.anything()
    );
    expect(supabase.rpc).not.toHaveBeenCalledWith(
      "update_message",
      expect.anything()
    );
  });
});
