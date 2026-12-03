import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMessageRow, parseRealtimeMessageRow } from "../../api/services/messaging";
import { mergeNewestPage } from "../dmMessageMerge";
import {
  DM_IMAGE_MAX_BYTES,
  dmImageAttachmentRejection,
  dmImageByteLengthAllowed,
  dmImageSendErrorMessage,
  isDmImageExpired,
  pendingPhotoResolved,
  planIndependentDmComposeSend,
  signedUrlNeedsRefresh,
  signedUrlRefreshAt,
  uploadFailureAllowsCommit,
} from "./clientPolicy";

const root = process.cwd();

function imageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    conversation_id: "22222222-2222-4222-8222-222222222222",
    sender_user_id: "33333333-3333-4333-8333-333333333333",
    body: "",
    client_message_id: "44444444-4444-4444-8444-444444444444",
    created_at: "2026-01-01T00:00:00.000Z",
    message_kind: "image",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
    ...overrides,
  };
}

describe("DM image message parsing", () => {
  it("parses an image row and its expiration metadata without an object path", () => {
    const parsed = parseMessageRow(
      imageRow({
        image_expires_at: "2026-01-15T00:00:00.000Z",
        image_expired_at: null,
        object_path: "r/secret",
      })
    );
    expect(parsed?.message_kind).toBe("image");
    expect(parsed?.image_expires_at).toBe("2026-01-15T00:00:00.000Z");
    expect(parsed?.image_expired_at).toBeNull();
    expect(parsed).not.toHaveProperty("object_path");
    expect(JSON.stringify(parsed)).not.toContain("r/secret");
  });

  it("parses a realtime image insert that has no expiration columns yet", () => {
    const parsed = parseRealtimeMessageRow(imageRow());
    expect(parsed?.message_kind).toBe("image");
    expect(parsed?.image_expires_at).toBeNull();
    expect(parsed?.image_expired_at).toBeNull();
  });

  it("keeps text, shared_post, and match_context parsing", () => {
    expect(
      parseMessageRow({
        ...imageRow(),
        message_kind: "text",
        body: "Hello",
      })?.message_kind
    ).toBe("text");
    expect(
      parseMessageRow({
        ...imageRow(),
        message_kind: "shared_post",
        body: "note",
        reference_type: "post",
        reference_id: "55555555-5555-4555-8555-555555555555",
        reference_snapshot: { v: 1, post_type: "hangout" },
      })?.message_kind
    ).toBe("shared_post");
    expect(
      parseMessageRow({
        ...imageRow(),
        message_kind: "match_context",
        body: "Matched",
        reference_type: "pair_up_match",
        reference_id: "66666666-6666-4666-8666-666666666666",
        reference_snapshot: {
          v: 1,
          subtype: "pair_up_match",
          caption: "Matched",
          occurs_at: null,
        },
      })?.message_kind
    ).toBe("match_context");
    expect(parseMessageRow({ ...imageRow(), message_kind: "gif" })).toBeNull();
  });

  it("replaces a realtime image with the list row that carries expiration", () => {
    const realtime = parseRealtimeMessageRow(imageRow())!;
    const listed = parseMessageRow(
      imageRow({ image_expires_at: "2026-01-15T00:00:00.000Z" })
    )!;
    const merged = mergeNewestPage([realtime], [listed]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.image_expires_at).toBe("2026-01-15T00:00:00.000Z");
  });
});

describe("DM image send policy", () => {
  it("rejects GIFs, video, and documents, and enforces the byte limit", () => {
    expect(dmImageAttachmentRejection({ name: "a.gif", type: "image/gif" })).toMatch(
      /GIF/i
    );
    expect(dmImageAttachmentRejection({ name: "a.mp4", type: "video/mp4" })).toMatch(
      /still photo/i
    );
    expect(dmImageAttachmentRejection({ name: "a.pdf", type: "application/pdf" })).toMatch(
      /still photo/i
    );
    expect(dmImageAttachmentRejection({ name: "a.jpg", type: "image/jpeg" })).toBeNull();
    expect(dmImageByteLengthAllowed(DM_IMAGE_MAX_BYTES)).toBe(true);
    expect(dmImageByteLengthAllowed(DM_IMAGE_MAX_BYTES + 1)).toBe(false);
  });

  it("treats an existing object as safe to commit and maps authorization failures", () => {
    expect(uploadFailureAllowsCommit("The resource already exists")).toBe(true);
    expect(uploadFailureAllowsCommit("permission denied")).toBe(false);
    expect(dmImageSendErrorMessage("DM_IMAGE_RESERVATION_EXPIRED")).toMatch(
      /choose it again/i
    );
    expect(dmImageSendErrorMessage("DM_STRANGER_LIMIT_REACHED")).toMatch(/reply/i);
    expect(dmImageSendErrorMessage("Unauthorized")).toMatch(/sign in/i);
    expect(dmImageSendErrorMessage("DM_DIRECT_ACCESS_DENIED")).toMatch(/can't message/i);
    expect(dmImageSendErrorMessage("Group has been deleted")).toMatch(
      /group has been deleted/i
    );
    expect(dmImageSendErrorMessage("Not a member")).toMatch(/no longer/i);
  });

  it("hides the sending preview once the committed client id is in the thread", () => {
    expect(
      pendingPhotoResolved(
        [{ client_message_id: "44444444-4444-4444-8444-444444444444" }],
        "44444444-4444-4444-8444-444444444444"
      )
    ).toBe(true);
    expect(pendingPhotoResolved([], "44444444-4444-4444-8444-444444444444")).toBe(
      false
    );
  });

  it("plans independent photo and text sends without racing a single request slot", () => {
    expect(
      planIndependentDmComposeSend({
        hasText: true,
        hasPhoto: true,
        isGroup: false,
        unlocked: true,
        canSend: true,
        messagesRemaining: null,
        qualifyingSentCount: 0,
      }).mode
    ).toBe("both");
    expect(
      planIndependentDmComposeSend({
        hasText: true,
        hasPhoto: true,
        isGroup: false,
        unlocked: false,
        canSend: true,
        messagesRemaining: 1,
        qualifyingSentCount: 1,
      }).mode
    ).toBe("text_only");
  });

  it("marks photos expired only from server metadata and refreshes signed URLs before they lapse", () => {
    const now = Date.parse("2026-01-10T00:00:00.000Z");
    expect(
      isDmImageExpired(
        {
          message_kind: "image",
          image_expires_at: "2026-01-15T00:00:00.000Z",
          image_expired_at: null,
        },
        now
      )
    ).toBe(false);
    expect(
      isDmImageExpired(
        {
          message_kind: "image",
          image_expires_at: "2026-01-01T00:00:00.000Z",
          image_expired_at: null,
        },
        now
      )
    ).toBe(true);
    expect(
      isDmImageExpired(
        {
          message_kind: "text",
          image_expires_at: "2026-01-01T00:00:00.000Z",
          image_expired_at: "2026-01-01T00:00:00.000Z",
        },
        now
      )
    ).toBe(false);
    const refreshAt = signedUrlRefreshAt(now, 120);
    expect(refreshAt - now).toBeLessThan(120_000);
    expect(signedUrlNeedsRefresh(refreshAt, refreshAt)).toBe(true);
    expect(signedUrlNeedsRefresh(refreshAt, refreshAt - 1)).toBe(false);
  });
});

describe("DM image client contract", () => {
  it("uploads with the signed token and renders photos without public URLs", () => {
    const api = readFileSync(join(root, "src/api/services/dmImage.ts"), "utf8");
    const bubble = readFileSync(
      join(root, "src/components/messages/DmImageBubble.tsx"),
      "utf8"
    );
    const page = readFileSync(
      join(root, "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );
    expect(api).toContain("uploadToSignedUrl");
    expect(api).toContain("upsert: false");
    expect(api).not.toContain("getPublicUrl");
    expect(api).toContain("dm-image-upload-url");
    expect(api).toContain("dm-image-commit");
    expect(api).toContain("dm-image-sign");
    expect(bubble).toContain("Photo expired");
    expect(bubble).toContain('alt="Photo"');
    expect(bubble).toContain("dm-photo-shimmer");
    expect(bubble).not.toContain("Loading photo…");
    expect(bubble).not.toContain("getPublicUrl");
    expect(bubble).not.toContain("object_path");
    expect(page).toContain("Add a photo");
    expect(page).toContain("DmComposerImagePlus");
    expect(page).toContain("Remove photo");
    expect(page).toContain('phase: "ready"');
    expect(page).toContain("Sending photo…");
    expect(page).toContain("planIndependentDmComposeSend");
    expect(page).toContain("Promise.allSettled");
    expect(page).toContain("markProgrammaticScroll");
    expect(page).toContain("preferEager={m.id === newestTipId}");
    const prepareStart = page.indexOf("const beginPhotoFile");
    const pickStart = page.indexOf("const handlePickPhoto");
    expect(page.slice(prepareStart, pickStart)).not.toContain("runPhotoSend");
    expect(page.indexOf('aria-label="Add a photo"')).toBeLessThan(
      page.indexOf('data-dm-composer-primary={editTarget ? "save" : "send"}')
    );
    // M5.4A: photo picker/preview shared by DM + group (not DM-gated).
    expect(page).not.toContain("{!isGroup ? (");
    expect(page).toContain("{photoUi && !editTarget ? (");
    expect(page).toContain("watchConversationMembersRealtime");
    expect(page).toContain("min-w-0 max-w-full");
    expect(page).toContain("h-24 w-24");
  });

  it("schedules DM prepare work and avoids a second native encode pass by default", () => {
    const prepare = readFileSync(
      join(root, "src/lib/dmImage/prepareDmImage.ts"),
      "utf8"
    );
    expect(prepare).toContain("yieldForDmImageUi");
    expect(prepare).toContain("isNativeApp()");
    expect(prepare).toContain("DM_IMAGE_SMALLER_POLICY");
    expect(prepare).toContain("normalizeImageForUploadWithPolicy");
    expect(prepare).not.toContain("getPublicUrl");
  });
});
