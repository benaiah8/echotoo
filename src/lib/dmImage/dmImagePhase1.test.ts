import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  shouldDropAbandonedReservation,
  shouldMarkPhotoExpired,
  storageRemoveSucceeded,
} from "../../../supabase/functions/_shared/dmImage/cleanup";
import { detectDmImageMagic, encodeMagicPrefix } from "../../../supabase/functions/_shared/dmImage/magic";
import {
  DM_IMAGE_EXPIRED_PREVIEW,
  DM_IMAGE_MAX_BYTES,
  DM_IMAGE_PREVIEW,
  decideDmImageCommitIdempotency,
  decideDmImageReservation,
  dmImageByteLengthAllowed,
} from "../../../supabase/functions/_shared/dmImage/policy";

const root = process.cwd();
const migration = readFileSync(
  join(root, "supabase/migrations/20261127120000_dm_image_messages.sql"),
  "utf8"
);

function jpeg(extra = 16): Uint8Array {
  const bytes = new Uint8Array(extra);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  return bytes;
}

function webp(): Uint8Array {
  const bytes = new Uint8Array(16);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x45, 0x42, 0x50], 8);
  return bytes;
}

describe("DM image magic bytes", () => {
  it("accepts JPEG and WebP and rejects GIF and PNG", () => {
    expect(detectDmImageMagic(jpeg())).toBe("image/jpeg");
    expect(detectDmImageMagic(webp())).toBe("image/webp");
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(detectDmImageMagic(gif)).toBeNull();
    expect(detectDmImageMagic(png)).toBeNull();
    expect(detectDmImageMagic(jpeg(4).subarray(0, 2))).toBeNull();
  });

  it("encodes a short prefix the SQL decoder can classify", () => {
    const prefix = encodeMagicPrefix(jpeg(32));
    expect(prefix.length).toBeGreaterThan(0);
    const decoded = Uint8Array.from(atob(prefix), (char) => char.charCodeAt(0));
    expect(decoded.length).toBeLessThanOrEqual(16);
    expect(detectDmImageMagic(decoded)).toBe("image/jpeg");
  });
});

describe("DM image reservation policy", () => {
  it("lets a request sender hold two slots and no third", () => {
    expect(
      decideDmImageReservation({
        mode: "request",
        qualifyingMessages: 0,
        otherPendingInConversation: 1,
        otherPendingForSender: 1,
        retryingOwnLiveReservation: false,
      }).ok
    ).toBe(true);
    const blocked = decideDmImageReservation({
      mode: "request",
      qualifyingMessages: 1,
      otherPendingInConversation: 1,
      otherPendingForSender: 1,
      retryingOwnLiveReservation: false,
    });
    expect(blocked).toEqual({ ok: false, code: "DM_STRANGER_LIMIT_REACHED" });
  });

  it("does not consume another slot when retrying the same live reservation", () => {
    expect(
      decideDmImageReservation({
        mode: "request",
        qualifyingMessages: 2,
        otherPendingInConversation: 2,
        otherPendingForSender: 3,
        retryingOwnLiveReservation: true,
      })
    ).toEqual({ ok: true });
  });

  it("caps pending uploads for full access without using the request cap", () => {
    expect(
      decideDmImageReservation({
        mode: "full",
        qualifyingMessages: 9,
        otherPendingInConversation: 0,
        otherPendingForSender: 2,
        retryingOwnLiveReservation: false,
      }).ok
    ).toBe(true);
    expect(
      decideDmImageReservation({
        mode: "full",
        qualifyingMessages: 0,
        otherPendingInConversation: 0,
        otherPendingForSender: 3,
        retryingOwnLiveReservation: false,
      })
    ).toEqual({ ok: false, code: "DM_IMAGE_RESERVATION_LIMIT" });
  });

  it("rejects a denied pair and an oversize object", () => {
    expect(
      decideDmImageReservation({
        mode: "denied",
        qualifyingMessages: 0,
        otherPendingInConversation: 0,
        otherPendingForSender: 0,
        retryingOwnLiveReservation: false,
      })
    ).toEqual({ ok: false, code: "DM_DIRECT_ACCESS_DENIED" });
    expect(dmImageByteLengthAllowed(1)).toBe(true);
    expect(dmImageByteLengthAllowed(DM_IMAGE_MAX_BYTES)).toBe(true);
    expect(dmImageByteLengthAllowed(DM_IMAGE_MAX_BYTES + 1)).toBe(false);
    expect(dmImageByteLengthAllowed(0)).toBe(false);
  });

  it("returns an existing image commit and conflicts with another kind", () => {
    expect(decideDmImageCommitIdempotency(null)).toBe("proceed");
    expect(decideDmImageCommitIdempotency("image")).toBe("return_existing");
    expect(decideDmImageCommitIdempotency("text")).toBe("conflict");
    expect(decideDmImageCommitIdempotency("shared_post")).toBe("conflict");
  });
});

describe("DM image cleanup", () => {
  it("treats a missing object as a successful delete", () => {
    expect(storageRemoveSucceeded(null)).toBe(true);
    expect(storageRemoveSucceeded("Object not found")).toBe(true);
    expect(storageRemoveSucceeded("permission denied")).toBe(false);
  });

  it("changes the inbox line only while that photo is still the latest message", () => {
    expect(
      shouldMarkPhotoExpired({
        lastMessageAt: "2026-01-01T00:00:00.000Z",
        messageCreatedAt: "2026-01-01T00:00:00.000Z",
        lastMessageSenderId: "sender",
        messageSenderId: "sender",
        lastMessagePreview: DM_IMAGE_PREVIEW,
      })
    ).toBe(true);
    expect(
      shouldMarkPhotoExpired({
        lastMessageAt: "2026-01-02T00:00:00.000Z",
        messageCreatedAt: "2026-01-01T00:00:00.000Z",
        lastMessageSenderId: "sender",
        messageSenderId: "sender",
        lastMessagePreview: DM_IMAGE_PREVIEW,
      })
    ).toBe(false);
    expect(DM_IMAGE_EXPIRED_PREVIEW).toBe("Photo expired");
  });

  it("keeps an abandoned reservation until storage deletion is confirmed after the upload token dies", () => {
    const createdAtMs = Date.parse("2026-01-01T00:00:00.000Z");
    const withinToken = createdAtMs + 60 * 60 * 1000;
    const afterToken = createdAtMs + 2 * 60 * 60 * 1000;
    const afterThreeHours = createdAtMs + 3 * 60 * 60 * 1000;

    expect(
      shouldDropAbandonedReservation({
        removalConfirmed: false,
        createdAtMs,
        nowMs: afterThreeHours,
      })
    ).toBe(false);
    expect(
      shouldDropAbandonedReservation({
        removalConfirmed: storageRemoveSucceeded("Object not found"),
        createdAtMs,
        nowMs: withinToken,
      })
    ).toBe(false);
    expect(
      shouldDropAbandonedReservation({
        removalConfirmed: storageRemoveSucceeded(null),
        createdAtMs,
        nowMs: afterToken,
      })
    ).toBe(true);
    expect(
      shouldDropAbandonedReservation({
        removalConfirmed: storageRemoveSucceeded("permission denied"),
        createdAtMs,
        nowMs: afterToken,
      })
    ).toBe(false);

    expect(migration).not.toContain("interval '3 hours'");
    expect(migration).toContain(
      "r.id = ANY (COALESCE(p_reservation_ids, ARRAY[]::uuid[]))"
    );
    expect(migration).toContain("r.created_at <= now() - interval '2 hours'");
    expect(migration).toContain("WHERE r.status = 'abandoned'");
    expect(migration).not.toContain("abandoned_at > now() - interval '3 hours'");
    expect(migration).not.toContain("abandoned_at < now() - interval '3 hours'");
  });
});

describe("DM image migration contract", () => {
  it("adds image without replacing send_message or the block helper", () => {
    expect(migration).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.send_message\s*\(/
    );
    expect(migration).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.users_are_blocked_pair\s*\(/
    );
    expect(migration).not.toMatch(/DELETE FROM storage\.objects/i);
    expect(migration).not.toMatch(/CREATE POLICY/i);
    expect(migration).toContain("message_kind = 'image'");
    expect(migration).toContain("message_kind IN ('text', 'shared_post', 'image')");
    expect(migration).toContain("FOR UPDATE");
    expect(migration).toContain("pg_advisory_xact_lock");
    expect(migration).toContain("'Photo'");
    expect(migration).toContain("'Photo expired'");
    expect(migration).toContain("interval '14 days'");
    expect(migration).toContain("1572864");
    expect(migration).toContain("public = false");
    expect(migration).toContain("dm-image-cleanup");
    expect(migration).not.toContain(".remove(");
    expect(migration).toContain("GRANT EXECUTE ON FUNCTION public.commit_dm_image_message");
    expect(migration).toContain("TO service_role");
    expect(migration).toContain("FROM PUBLIC, anon, authenticated");
  });

  it("keeps text, shared_post, and match_context shape checks", () => {
    expect(migration).toContain("message_kind = 'text'");
    expect(migration).toContain("message_kind = 'shared_post'");
    expect(migration).toContain("message_kind = 'match_context'");
    expect(migration).toContain("DM_STRANGER_LIMIT_REACHED");
    expect(migration).toContain("users_are_blocked_pair");
    expect(migration).toContain("history_visible_after");
  });
});

describe("DM image edge functions", () => {
  it("signs uploads without upsert and commits only through the service role", () => {
    const upload = readFileSync(
      join(root, "supabase/functions/dm-image-upload-url/index.ts"),
      "utf8"
    );
    const commit = readFileSync(
      join(root, "supabase/functions/dm-image-commit/index.ts"),
      "utf8"
    );
    const sign = readFileSync(
      join(root, "supabase/functions/dm-image-sign/index.ts"),
      "utf8"
    );
    const cleanup = readFileSync(
      join(root, "supabase/functions/dm-image-cleanup/index.ts"),
      "utf8"
    );
    expect(upload).toContain("upsert: false");
    expect(upload).not.toContain("upsert: true");
    expect(commit).toContain("detectDmImageMagic");
    expect(commit).toContain('rpc("commit_dm_image_message"');
    expect(sign).toContain("createSignedUrl");
    expect(sign).not.toContain("objectPath");
    expect(sign).not.toContain("imgUrlPublic");
    expect(sign).not.toContain("getSignedUrl");
    expect(cleanup).toContain(".remove(");
    expect(cleanup).not.toContain("storage.objects");
  });
});

describe("pending messaging work stays intact", () => {
  it("keeps Realtime auth and the direct-message layout edits", () => {
    const page = readFileSync(
      join(root, "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );
    const helper = readFileSync(
      join(root, "src/lib/conversationMembersRealtimeAuth.ts"),
      "utf8"
    );
    expect(helper).toContain("realtime.setAuth");
    expect(helper).not.toContain('table: "messages"');
    expect(page).toContain("watchConversationMembersRealtime");
    expect(page).toContain("min-w-0 max-w-full");
    expect(page).toContain('kind === "image"');
    const thread = readFileSync(
      join(root, "src/hooks/useDirectConversationRealtime.ts"),
      "utf8"
    );
    expect(thread).toContain('table: "messages"');
    expect(thread).not.toContain("conversationMembersRealtimeAuth");
  });
});
