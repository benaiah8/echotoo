/**
 * Deletes expired photo objects and abandoned upload objects through the
 * Storage API, then records that deletion. Safe to run again.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {
  authorizeInternalPushRequest,
  corsHeaders,
  jsonResponse,
} from "../_shared/push/edgeAuth.ts";
import { storageRemoveSucceeded } from "../_shared/dmImage/cleanup.ts";

const LOG = "[dm-image-cleanup]";

type ClaimRow = {
  target_kind?: string;
  target_id?: string;
  object_path?: string;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Server misconfigured" }, 500);
  }
  if (!authorizeInternalPushRequest(req, serviceRoleKey)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let limit = 40;
  try {
    const body = await req.json();
    if (typeof body?.limit === "number" && Number.isFinite(body.limit)) {
      limit = Math.max(1, Math.min(50, Math.floor(body.limit)));
    }
  } catch {
    limit = 40;
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const claimed = await admin.rpc("claim_dm_image_cleanup", { p_limit: limit });
  if (claimed.error) {
    console.error(LOG, "claim_failed", claimed.error.message.slice(0, 120));
    return jsonResponse({ error: "Cleanup claim failed" }, 500);
  }

  const rows = (Array.isArray(claimed.data) ? claimed.data : []) as ClaimRow[];
  const messageIds: string[] = [];
  const reservationIds: string[] = [];
  let removeFailed = 0;

  for (const row of rows) {
    const path = (row.object_path ?? "").trim();
    const id = (row.target_id ?? "").trim();
    const kind = row.target_kind;
    if (!path.startsWith("r/") || path.includes("..") || !id) {
      removeFailed += 1;
      continue;
    }
    const removed = await admin.storage.from("dm-images").remove([path]);
    const message = removed.error?.message ?? null;
    if (!storageRemoveSucceeded(message)) {
      // Leave the row out of the completion lists so a later run can retry it.
      removeFailed += 1;
      console.error(LOG, "remove_failed", { kind, detail: message?.slice(0, 80) });
      continue;
    }
    if (kind === "message") messageIds.push(id);
    else if (kind === "reservation") reservationIds.push(id);
  }

  const completed = await admin.rpc("complete_dm_image_cleanup", {
    p_message_ids: messageIds,
    p_reservation_ids: reservationIds,
  });
  if (completed.error) {
    console.error(LOG, "complete_failed", completed.error.message.slice(0, 120));
    return jsonResponse({ error: "Cleanup record failed", removeFailed }, 500);
  }

  return jsonResponse({
    claimed: rows.length,
    messagesExpired: messageIds.length,
    reservationsAbandoned: reservationIds.length,
    removeFailed,
    result: completed.data ?? null,
  }, 200);
});
