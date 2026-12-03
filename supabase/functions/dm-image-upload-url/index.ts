/**
 * Authenticated upload authorization for one direct-message image.
 * Returns a signed upload token for the reserved path. upsert is never enabled.
 * The storage-js token itself lasts two hours; the reservation expires in 15 minutes
 * and commit rejects anything outside that window.
 */
import {
  isUuid,
  jsonResponse,
  requireUser,
  rpcErrorStatus,
  rpcMessage,
} from "../_shared/dmImage/edgeHttp.ts";

const LOG = "[dm-image-upload-url]";

Deno.serve(async (req) => {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { conversationId?: string; clientMessageId?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const conversationId = (body.conversationId ?? "").trim();
  const clientMessageId = (body.clientMessageId ?? "").trim();
  if (!isUuid(conversationId) || !isUuid(clientMessageId)) {
    return jsonResponse({ error: "Invalid conversation or client_message_id" }, 400);
  }

  const { data, error } = await auth.asUser.rpc("reserve_dm_image_upload", {
    p_conversation_id: conversationId,
    p_client_message_id: clientMessageId,
  });

  if (error) {
    const message = rpcMessage(error);
    console.error(LOG, "reserve_failed", { code: message.slice(0, 80) });
    return jsonResponse({ error: message }, rpcErrorStatus(message));
  }

  const reserved = data as {
    already_committed?: boolean;
    reused?: boolean;
    object_path?: string;
    authorization_expires_at?: string;
    message?: Record<string, unknown>;
  } | null;

  if (reserved?.already_committed) {
    return jsonResponse({
      alreadyCommitted: true,
      message: reserved.message ?? null,
    }, 200);
  }

  const objectPath = (reserved?.object_path ?? "").trim();
  if (!objectPath.startsWith("r/") || objectPath.includes("..")) {
    console.error(LOG, "invalid_reserved_path");
    return jsonResponse({ error: "Reservation failed" }, 500);
  }

  const signed = await auth.admin.storage
    .from("dm-images")
    .createSignedUploadUrl(objectPath, { upsert: false });

  if (signed.error || !signed.data?.token || !signed.data.signedUrl) {
    console.error(LOG, "sign_upload_failed", {
      message: signed.error?.message?.slice(0, 120) ?? "missing token",
    });
    return jsonResponse({ error: "Could not authorize upload" }, 500);
  }

  return jsonResponse({
    alreadyCommitted: false,
    reused: reserved?.reused === true,
    path: signed.data.path,
    token: signed.data.token,
    signedUrl: signed.data.signedUrl,
    upsert: false,
    authorizationExpiresAt: reserved?.authorization_expires_at ?? null,
  }, 200);
});
