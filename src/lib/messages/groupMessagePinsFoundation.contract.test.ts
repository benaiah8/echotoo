/**
 * M6.2 — Group message pinning database foundation (source/SQL contract).
 * Does NOT prove live database behavior; migration is local-only / not applied.
 * Concurrency/runtime cases below are source-contract assertions only.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION =
  "supabase/migrations/20261230120000_group_message_pins_foundation.sql";

function sql(): string {
  return readFileSync(join(process.cwd(), MIGRATION), "utf8");
}

function fnBody(createNeedle: string, commentNeedle: string): string {
  const s = sql();
  const start = s.indexOf(createNeedle);
  const end = s.indexOf(commentNeedle);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return s.slice(start, end);
}

function pinBody(): string {
  return fnBody(
    "CREATE OR REPLACE FUNCTION public.pin_group_message(",
    "COMMENT ON FUNCTION public.pin_group_message(uuid, uuid)"
  );
}

function unpinBody(): string {
  return fnBody(
    "CREATE OR REPLACE FUNCTION public.unpin_group_message(",
    "COMMENT ON FUNCTION public.unpin_group_message(uuid, uuid)"
  );
}

function listBody(): string {
  return fnBody(
    "CREATE OR REPLACE FUNCTION public.list_group_message_pins(",
    "COMMENT ON FUNCTION public.list_group_message_pins(uuid)"
  );
}

describe("M6.2 migration presence", () => {
  it("is a single new local migration after group image / duo comment", () => {
    const names = readdirSync(join(process.cwd(), "supabase/migrations")).filter(
      (n) => n.includes("group_message_pins")
    );
    expect(names).toEqual([
      "20261230120000_group_message_pins_foundation.sql",
    ]);
    expect(MIGRATION > "supabase/migrations/20261229120000_").toBe(true);
    expect(sql().length).toBeGreaterThan(2000);
  });

  it("does not rewrite Reply/Edit/Image/send RPCs", () => {
    const s = sql();
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.send_message/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.update_message/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.reserve_dm_image_upload/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.commit_dm_image_message/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.list_messages/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.dm_message_client_json/i
    );
  });
});

describe("M6.2 table and composite conversation identity", () => {
  const s = sql();

  it("creates conversation_message_pins with required columns and PK", () => {
    expect(s).toContain("CREATE TABLE IF NOT EXISTS public.conversation_message_pins");
    expect(s).toContain("conversation_id uuid NOT NULL");
    expect(s).toContain("message_id uuid NOT NULL");
    expect(s).toContain("pinned_by uuid NOT NULL");
    expect(s).toContain("pinned_at timestamptz NOT NULL DEFAULT now()");
    expect(s).toContain("PRIMARY KEY (conversation_id, message_id)");
  });

  it("enforces same-conversation via composite FK (not message id alone)", () => {
    expect(s).toContain("messages_id_conversation_id_key");
    expect(s).toContain("UNIQUE (id, conversation_id)");
    expect(s).toContain(
      "CONSTRAINT conversation_message_pins_message_same_conversation_fkey"
    );
    expect(s).toContain(
      "FOREIGN KEY (message_id, conversation_id)"
    );
    expect(s).toContain(
      "REFERENCES public.messages (id, conversation_id)"
    );
    expect(s).toContain("ON DELETE CASCADE");
  });

  it("indexes list order and cascades conversation deletes", () => {
    expect(s).toContain(
      "conversation_message_pins_conversation_pinned_at_idx"
    );
    expect(s).toContain(
      "(conversation_id, pinned_at DESC, message_id DESC)"
    );
    expect(s).toContain(
      "REFERENCES public.conversations (id)"
    );
  });

  it("cascades pin rows when pinner / message / conversation is deleted", () => {
    expect(s).toMatch(
      /pinned_by uuid NOT NULL\s+REFERENCES auth\.users \(id\)\s+ON DELETE CASCADE/
    );
    expect(s).toMatch(
      /REFERENCES public\.messages \(id, conversation_id\)\s+ON DELETE CASCADE/
    );
    expect(s).toMatch(
      /REFERENCES public\.conversations \(id\)\s+ON DELETE CASCADE/
    );
  });
});

describe("M6.2 pin_group_message authorization and eligibility", () => {
  const body = pinBody();

  it("1) active admin can pin — SECURITY DEFINER + admin + active membership", () => {
    expect(body).toContain("SECURITY DEFINER");
    expect(body).toMatch(/SET search_path TO public,\s*pg_temp/);
    expect(body).toContain("auth.uid()");
    expect(body).toContain("Not authenticated");
    expect(body).toContain("m.role = 'admin'");
    expect(body).toContain("m.left_at IS NULL");
    expect(body).toContain("Admin access required");
  });

  it("2) regular member cannot pin (admin role required)", () => {
    expect(body).toContain("Admin access required");
    expect(body).toContain("v_is_admin");
    expect(body).toContain("IF NOT v_is_admin THEN");
  });

  it("3) former member cannot pin (left_at IS NULL required)", () => {
    expect(body).toContain("Not a member of this conversation");
    expect(body).toContain("m.left_at IS NULL");
  });

  it("4) dissolved group rejects pin", () => {
    expect(body).toContain("v_dissolved_at IS NOT NULL");
    expect(body).toContain("Group has been deleted");
  });

  it("5) direct conversation rejects pin", () => {
    expect(body).toContain("v_kind <> 'group'");
    expect(body).toContain("Pins are only supported in group conversations");
  });

  it("6) cross-conversation message rejected", () => {
    expect(body).toContain("m.conversation_id = p_conversation_id");
    expect(body).toContain("Message not found");
    // Composite FK also present at table level
    expect(sql()).toContain(
      "FOREIGN KEY (message_id, conversation_id)"
    );
  });

  it("7) unsupported message kind rejected (match_context)", () => {
    expect(body).toContain("This message cannot be pinned");
    expect(body).toContain("'text'");
    expect(body).toContain("'image'");
    expect(body).toContain("'shared_post'");
    expect(body).not.toContain("'match_context'");
  });

  it("8) duplicate pin is idempotent", () => {
    expect(body).toContain("ON CONFLICT (conversation_id, message_id) DO NOTHING");
    expect(body).toContain("'already_pinned'");
    expect(body).toContain("v_already := true");
  });

  it("9–10) maximum 5 pins enforced under conversations FOR UPDATE (source concurrency)", () => {
    const lockAt = body.indexOf("FOR UPDATE");
    const countAt = body.indexOf("v_pin_count >= 5");
    const insertAt = body.indexOf(
      "INSERT INTO public.conversation_message_pins"
    );
    expect(lockAt).toBeGreaterThan(-1);
    expect(countAt).toBeGreaterThan(lockAt);
    expect(insertAt).toBeGreaterThan(countAt);
    expect(body).toContain("PIN_LIMIT_REACHED");
    expect(body).toContain("FROM public.conversations c");
    // Source contract only — does not execute concurrent sixth-pin race.
    expect(sql()).toContain(
      "An unlocked COUNT + INSERT is NOT sufficient"
    );
  });

  it("does not modify the original message or bump unread/push", () => {
    expect(body).not.toMatch(/UPDATE\s+public\.messages/i);
    expect(body).not.toMatch(/unread_count\s*=/);
    expect(body).not.toContain("enqueue_dm_push_outbox_for_message");
    expect(body).not.toContain("send-dm-push");
    expect(body).not.toContain("net.http_post");
    expect(body).not.toContain("last_message_preview =");
    expect(body).toContain("does NOT touch unread_count or push outbox");
  });
});

describe("M6.2 unpin_group_message", () => {
  const body = unpinBody();

  it("11) active admin can unpin", () => {
    expect(body).toContain("SECURITY DEFINER");
    expect(body).toContain("m.role = 'admin'");
    expect(body).toContain("m.left_at IS NULL");
    expect(body).toContain("DELETE FROM public.conversation_message_pins");
    expect(body).toContain("'unpinned'");
  });

  it("12) regular member cannot unpin", () => {
    expect(body).toContain("Admin access required");
    expect(body).toContain("IF NOT v_is_admin THEN");
  });

  it("13) missing pin unpin is safe", () => {
    expect(body).toContain("(v_deleted > 0)");
    expect(body).toContain("GET DIAGNOSTICS v_deleted = ROW_COUNT");
    // No RAISE when zero rows deleted
    expect(body).not.toContain("Pin not found");
  });

  it("dissolved / non-group / non-member rejected; no message mutation", () => {
    expect(body).toContain("Group has been deleted");
    expect(body).toContain("Pins are only supported in group conversations");
    expect(body).toContain("Not a member of this conversation");
    expect(body).not.toMatch(/UPDATE\s+public\.messages/i);
    expect(body).not.toMatch(/DELETE\s+FROM\s+public\.messages/i);
    expect(body).not.toMatch(/unread_count\s*=/);
    expect(body).toContain("does NOT touch unread_count or push outbox");
  });
});

describe("M6.2 list_group_message_pins", () => {
  const body = listBody();

  it("14) active member can list (not admin-only)", () => {
    expect(body).toContain("SECURITY DEFINER");
    expect(body).toContain("m.left_at IS NULL");
    expect(body).toContain("Not a member of this conversation");
    expect(body).not.toContain("Admin access required");
    expect(body).not.toContain("role = 'admin'");
  });

  it("15) nonmember cannot list", () => {
    expect(body).toContain("Not a member of this conversation");
    expect(body).toContain("auth.uid()");
  });

  it("16) history visibility enforced", () => {
    expect(body).toContain("history_visible_after");
    expect(body).toContain("m.created_at >= v_history_visible_after");
  });

  it("17) image paths remain private; safe previews only", () => {
    expect(body).toContain("'Photo'");
    expect(body).toContain("'Photo expired'");
    expect(body).toContain("'Shared post'");
    expect(body).toContain("left(btrim(COALESCE(m.body, '')), 140)");
    expect(body).toContain("LEFT JOIN public.dm_image_objects");
    expect(body).toContain("img.expires_at");
    expect(body).toContain("img.expired_at");
    // Join uses expiry columns only — must not SELECT Storage path fields.
    expect(body).not.toMatch(/img\.object_path|SELECT[\s\S]*object_path/i);
    expect(body).not.toContain("reference_snapshot");
    expect(body).not.toMatch(/\bsigned_url\b/i);
  });

  it("returns deterministic order and limits to 5", () => {
    expect(body).toContain("ORDER BY p.pinned_at DESC, p.message_id DESC");
    expect(body).toContain("LIMIT 5");
    expect(body).toContain("'pins'");
  });

  it("18) edited messages retain pin identity (no message rewrite; edited_at surfaced)", () => {
    expect(body).toContain("m.edited_at");
    expect(body).toContain("p.message_id");
    expect(pinBody()).not.toMatch(/UPDATE\s+public\.messages/i);
  });
});

describe("M6.2 lifecycle and grants", () => {
  const s = sql();

  it("19) deleted messages/conversations clean up pins (ON DELETE CASCADE)", () => {
    expect(s).toMatch(
      /REFERENCES public\.messages \(id, conversation_id\)\s+ON DELETE CASCADE/
    );
    expect(s).toMatch(
      /REFERENCES public\.conversations \(id\)\s+ON DELETE CASCADE/
    );
  });

  it("20) no unread/push side effects in pin/unpin", () => {
    const pin = pinBody();
    const unpin = unpinBody();
    for (const body of [pin, unpin]) {
      expect(body).not.toMatch(/unread_count\s*=/);
      expect(body).not.toContain("enqueue_dm_push_outbox_for_message");
      expect(body).not.toContain("net.http_post");
    }
  });

  it("21) no direct client write (or select) grants on pin table", () => {
    expect(s).toContain("ENABLE ROW LEVEL SECURITY");
    expect(s).toMatch(
      /REVOKE ALL ON TABLE public\.conversation_message_pins\s+FROM PUBLIC, anon, authenticated/
    );
    expect(s).not.toMatch(
      /GRANT\s+(INSERT|UPDATE|DELETE|ALL)\s+ON\s+(TABLE\s+)?public\.conversation_message_pins/i
    );
    expect(s).not.toMatch(
      /GRANT\s+SELECT\s+ON\s+(TABLE\s+)?public\.conversation_message_pins/i
    );
  });

  it("22) EXECUTE grants authenticated-only; PUBLIC/anon revoked", () => {
    for (const sig of [
      "public.pin_group_message(uuid, uuid)",
      "public.unpin_group_message(uuid, uuid)",
      "public.list_group_message_pins(uuid)",
    ]) {
      expect(s).toContain(`REVOKE ALL ON FUNCTION ${sig}`);
      expect(s).toContain("FROM PUBLIC, anon");
      expect(s).toContain(`GRANT EXECUTE ON FUNCTION ${sig}`);
      expect(s).toContain("TO authenticated");
    }
  });
});

describe("M6.2 Realtime readiness (decision documented, not published)", () => {
  const s = sql();

  it("does not add pins table to supabase_realtime publication", () => {
    expect(s).not.toMatch(/ALTER\s+PUBLICATION\s+supabase_realtime/i);
    expect(s).not.toMatch(/ADD\s+TABLE[\s\S]{0,40}conversation_message_pins/i);
    expect(s).toContain("Do NOT publish conversation_message_pins yet");
    expect(s).toContain("history_visible_after");
  });
});
