/**
 * Downloads the reserved object, checks JPEG/WebP magic bytes and size,
 * then commits through the service-role RPC. Callers cannot commit directly.
 */
import {
  isUuid,
  jsonResponse,
  requireUser,
  rpcErrorStatus,
  rpcMessage,
} from "../_shared/dmImage/edgeHttp.ts";
import {
  detectDmImageMagic,
  encodeMagicPrefix,
} from "../_shared/dmImage/magic.ts";
import { dmImageByteLengthAllowed } from "../_shared/dmImage/policy.ts";

const LOG = "[dm-image-commit]";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

  const lookup = await auth.asUser.rpc("lookup_dm_image_reservation", {
    p_conversation_id: conversationId,
    p_client_message_id: clientMessageId,
  });

  if (lookup.error) {
    const message = rpcMessage(lookup.error);
    return jsonResponse({ error: message }, rpcErrorStatus(message));
  }

  const looked = lookup.data as {
    already_committed?: boolean;
    message_id?: string;
    object_path?: string;
  } | null;

  if (looked?.already_committed) {
    return jsonResponse({
      alreadyCommitted: true,
      created: false,
      messageId: looked.message_id ?? null,
    }, 200);
  }

  const objectPath = (looked?.object_path ?? "").trim();
  if (!objectPath.startsWith("r/") || objectPath.includes("..")) {
    return jsonResponse({ error: "Reservation failed" }, 500);
  }

  let bytes: Uint8Array | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const downloaded = await auth.admin.storage.from("dm-images").download(objectPath);
    if (!downloaded.error && downloaded.data) {
      const buffer = new Uint8Array(await downloaded.data.arrayBuffer());
      if (dmImageByteLengthAllowed(buffer.byteLength)) {
        bytes = buffer;
        break;
      }
      return jsonResponse({ error: "DM_IMAGE_UNSUPPORTED_FORMAT" }, 400);
    }
    if (attempt < 2) await sleep(250);
  }

  if (!bytes) {
    return jsonResponse({ error: "DM_IMAGE_OBJECT_NOT_READY" }, 400);
  }

  const format = detectDmImageMagic(bytes);
  if (!format) {
    return jsonResponse({ error: "DM_IMAGE_UNSUPPORTED_FORMAT" }, 400);
  }

  const committed = await auth.admin.rpc("commit_dm_image_message", {
    p_sender_user_id: auth.userId,
    p_conversation_id: conversationId,
    p_client_message_id: clientMessageId,
    p_magic_prefix_b64: encodeMagicPrefix(bytes),
    p_byte_size: bytes.byteLength,
  });

  if (committed.error) {
    const message = rpcMessage(committed.error);
    console.error(LOG, "commit_failed", { code: message.slice(0, 80), format });
    return jsonResponse({ error: message }, rpcErrorStatus(message));
  }

  const result = committed.data as {
    created?: boolean;
    message?: Record<string, unknown>;
  } | null;

  return jsonResponse({
    alreadyCommitted: result?.created === false,
    created: result?.created === true,
    message: result?.message ?? null,
  }, 200);
});
