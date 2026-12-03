/**
 * send-comment-push — service/internal push for post comments and replies.
 * Does not insert notifications rows. Drain-only (outbox claimed via RPC).
 *
 * Mode: POST { drain_outbox: true, limit?: number }
 */
import { getFcmAccessToken } from "../_shared/push/fcm.ts";
import {
  authorizeInternalPushRequest,
  corsHeaders,
  createServiceRoleClient,
  jsonResponse,
} from "../_shared/push/edgeAuth.ts";
import { buildPostRouteFcmPayload } from "../_shared/push/payloadBuilders.ts";
import { loadPushDeviceTargets } from "../_shared/push/recipientDevices.ts";
import {
  sendPushToDeviceTargets,
  formatPushFailuresSummary,
} from "../_shared/push/sendPushToUsers.ts";

const LOG_PREFIX = "[send-comment-push]";
const DEFAULT_OUTBOX_LIMIT = 25;

type DrainBody = {
  drain_outbox?: boolean;
  limit?: number;
};

type OutboxFinishStatus =
  | "sent"
  | "failed"
  | "skipped_no_tokens"
  | "skipped_stale"
  | "pending";

type ClaimedOutboxRow = {
  id: string;
  recipient_user_id: string;
  comment_id: string;
  post_id: string;
  actor_id: string;
  post_type: string;
  body: string;
};

async function finishOutboxRow(
  supabaseAdmin: ReturnType<typeof createServiceRoleClient>,
  id: string,
  status: OutboxFinishStatus,
  devicesSent: number,
  lastError?: string
): Promise<void> {
  const { error } = await supabaseAdmin.rpc("finish_comment_push_outbox_row", {
    p_id: id,
    p_status: status,
    p_devices_sent: devicesSent,
    p_last_error: lastError ?? null,
  });

  if (error) {
    console.error(`${LOG_PREFIX} finish outbox ${id}:`, error.message);
  }
}

async function deliveryState(
  supabaseAdmin: ReturnType<typeof createServiceRoleClient>,
  row: ClaimedOutboxRow
): Promise<"current" | "stale" | "retry"> {
  const { data, error } = await supabaseAdmin.rpc(
    "comment_push_delivery_state",
    {
      p_comment_id: row.comment_id,
      p_recipient_user_id: row.recipient_user_id,
      p_actor_user_id: row.actor_id,
      p_post_id: row.post_id,
    }
  );

  if (error) {
    console.error(`${LOG_PREFIX} delivery_state ${row.id}:`, error.message);
    return "retry";
  }

  if (data === "current") return "current";
  if (data === "stale") return "stale";
  return "retry";
}

async function sendCommentPush(options: {
  supabaseAdmin: ReturnType<typeof createServiceRoleClient>;
  accessToken: string;
  projectId: string;
  recipientUserId: string;
  postId: string;
  postType: string;
  actorId: string;
  body: string;
}): Promise<{ sent: number; skipped?: string; error?: string }> {
  const deviceLoad = await loadPushDeviceTargets(
    options.supabaseAdmin,
    [options.recipientUserId],
    { logPrefix: LOG_PREFIX, platforms: ["android", "ios"] }
  );

  if (!deviceLoad.ok) {
    return {
      sent: 0,
      error: deviceLoad.message ?? deviceLoad.skipped ?? "device_load_failed",
    };
  }
  if (deviceLoad.targets.length === 0) {
    return { sent: 0, skipped: "no_push_tokens" };
  }

  const data = buildPostRouteFcmPayload({
    type: "activity_comment",
    title: "New comment",
    body: options.body,
    postId: options.postId,
    postType: options.postType,
    actorId: options.actorId,
  });

  const batch = await sendPushToDeviceTargets({
    accessToken: options.accessToken,
    projectId: options.projectId,
    targets: deviceLoad.targets,
    data,
    logPrefix: LOG_PREFIX,
    fcmSendOptions: {
      androidDelivery: "notification_and_data",
      defaultNotification: {
        title: data.title ?? "New comment",
        body: data.body ?? "Someone commented on your post.",
      },
    },
  });

  if (batch.sent > 0) {
    return { sent: batch.sent };
  }

  return {
    sent: 0,
    error: formatPushFailuresSummary(batch.failures) ?? "push delivery failed",
  };
}

async function drainOutbox(
  supabaseAdmin: ReturnType<typeof createServiceRoleClient>,
  accessToken: string,
  projectId: string,
  limit: number
): Promise<Response> {
  const { data: rows, error } = await supabaseAdmin.rpc(
    "claim_comment_push_outbox_batch",
    { p_limit: limit }
  );

  if (error) {
    console.error(`${LOG_PREFIX} claim outbox:`, error.message);
    return jsonResponse({ error: error.message }, 500);
  }

  const claimed = (rows ?? []) as ClaimedOutboxRow[];
  let processed = 0;
  let sentTotal = 0;
  let skippedNoTokens = 0;
  let skippedStale = 0;
  let failed = 0;
  let retried = 0;

  for (const row of claimed) {
    const id = row.id;
    processed++;

    const state = await deliveryState(supabaseAdmin, row);
    if (state === "stale") {
      await finishOutboxRow(supabaseAdmin, id, "skipped_stale", 0);
      skippedStale++;
      continue;
    }
    if (state === "retry") {
      await finishOutboxRow(
        supabaseAdmin,
        id,
        "pending",
        0,
        "delivery_state_retry"
      );
      retried++;
      continue;
    }

    const result = await sendCommentPush({
      supabaseAdmin,
      accessToken,
      projectId,
      recipientUserId: row.recipient_user_id,
      postId: row.post_id,
      postType: row.post_type,
      actorId: row.actor_id,
      body: row.body,
    });

    if (result.skipped === "no_push_tokens") {
      await finishOutboxRow(supabaseAdmin, id, "skipped_no_tokens", 0);
      skippedNoTokens++;
      continue;
    }

    if (result.sent > 0) {
      await finishOutboxRow(supabaseAdmin, id, "sent", result.sent);
      sentTotal += result.sent;
      continue;
    }

    await finishOutboxRow(
      supabaseAdmin,
      id,
      "failed",
      0,
      result.error ?? "push delivery failed"
    );
    failed++;
  }

  return jsonResponse(
    {
      ok: true,
      claimed: claimed.length,
      processed,
      sentTotal,
      skippedNoTokens,
      skippedStale,
      failed,
      retried,
    },
    200
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Server misconfigured" }, 500);
  }
  if (!serviceAccountJson?.trim()) {
    return jsonResponse({ error: "Push not configured on server" }, 503);
  }
  if (!authorizeInternalPushRequest(req, serviceRoleKey)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let body: DrainBody;
  try {
    body = (await req.json()) as DrainBody;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  if (body.drain_outbox !== true) {
    return jsonResponse({ error: "drain_outbox required" }, 400);
  }

  const supabaseAdmin = createServiceRoleClient(supabaseUrl, serviceRoleKey);

  let accessToken: string;
  let projectId: string;
  try {
    const t = await getFcmAccessToken(serviceAccountJson);
    accessToken = t.accessToken;
    projectId = t.projectId;
  } catch (e) {
    console.error(`${LOG_PREFIX} FCM auth:`, e);
    return jsonResponse({ error: "Failed to authorize FCM" }, 500);
  }

  const limit = Math.min(
    Math.max(Number(body.limit) || DEFAULT_OUTBOX_LIMIT, 1),
    100
  );
  return drainOutbox(supabaseAdmin, accessToken, projectId, limit);
});
