/**
 * Short-lived signed download URLs for image messages the caller can already read.
 * Object paths are not returned. Public media helpers are not used.
 */
import {
  isUuid,
  jsonResponse,
  requireUser,
  rpcErrorStatus,
  rpcMessage,
} from "../_shared/dmImage/edgeHttp.ts";
import { DM_IMAGE_DOWNLOAD_TTL_SEC, DM_IMAGE_SIGN_BATCH_LIMIT } from "../_shared/dmImage/policy.ts";

const LOG = "[dm-image-sign]";

Deno.serve(async (req) => {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { messageIds?: string[] };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const messageIds = Array.isArray(body.messageIds)
    ? body.messageIds.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean)
    : [];
  if (
    messageIds.length < 1 ||
    messageIds.length > DM_IMAGE_SIGN_BATCH_LIMIT ||
    messageIds.some((id) => !isUuid(id))
  ) {
    return jsonResponse({ error: "Invalid image sign batch" }, 400);
  }

  const listed = await auth.admin.rpc("list_dm_image_sign_targets", {
    p_user_id: auth.userId,
    p_message_ids: messageIds,
  });

  if (listed.error) {
    const message = rpcMessage(listed.error);
    return jsonResponse({ error: message }, rpcErrorStatus(message));
  }

  const targets = Array.isArray(listed.data) ? listed.data : [];
  const images: Array<{
    messageId: string;
    expired: boolean;
    signedUrl?: string;
    expiresIn?: number;
  }> = [];

  for (const raw of targets) {
    const row = raw as {
      message_id?: string;
      object_path?: string | null;
      expired?: boolean;
    };
    const messageId = (row.message_id ?? "").trim();
    if (!isUuid(messageId)) continue;
    if (row.expired || !row.object_path) {
      images.push({ messageId, expired: true });
      continue;
    }
    const signed = await auth.admin.storage
      .from("dm-images")
      .createSignedUrl(row.object_path, DM_IMAGE_DOWNLOAD_TTL_SEC);
    if (signed.error || !signed.data?.signedUrl) {
      console.error(LOG, "sign_download_failed", {
        messageId,
        detail: signed.error?.message?.slice(0, 80) ?? "missing url",
      });
      images.push({ messageId, expired: false });
      continue;
    }
    images.push({
      messageId,
      expired: false,
      signedUrl: signed.data.signedUrl,
      expiresIn: DM_IMAGE_DOWNLOAD_TTL_SEC,
    });
  }

  return jsonResponse({ images }, 200);
});
