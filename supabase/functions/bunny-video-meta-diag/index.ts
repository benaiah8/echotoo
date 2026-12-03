/**
 * bunny-video-meta-diag — TEMPORARY operator-only orientation diagnostic.
 *
 * Uses existing BUNNY_STREAM_* Edge secrets. Read-only Postgres select.
 * Auth: authorizeInternalPushRequest (INTERNAL_PUSH_SECRET or service-role bearer).
 *
 * Deploy only for verification, then undeploy and delete this function.
 */
import {
  authorizeInternalPushRequest,
  createServiceRoleClient,
} from "../_shared/push/edgeAuth.ts";
import { fetchBunnyCodedMeta } from "./bunnyFetch.ts";
import {
  LOG_PREFIX,
  buildDiagVideoRow,
  diagCorsHeaders,
  diagJsonResponse,
  parseDiagGuidRequest,
} from "./helpers.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: diagCorsHeaders });
  }

  if (req.method !== "POST") {
    return diagJsonResponse({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const bunnyApiKey = Deno.env.get("BUNNY_STREAM_API_KEY");
  const bunnyLibraryId = Deno.env.get("BUNNY_STREAM_LIBRARY_ID");

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(`${LOG_PREFIX} Missing Supabase env`);
    return diagJsonResponse({ error: "Server misconfigured" }, 500);
  }

  // Enforce internal auth before Bunny or database access.
  if (!authorizeInternalPushRequest(req, serviceRoleKey)) {
    return diagJsonResponse({ error: "Unauthorized" }, 401);
  }

  if (!bunnyApiKey?.trim() || !bunnyLibraryId?.trim()) {
    console.error(`${LOG_PREFIX} Missing Bunny env`);
    return diagJsonResponse({ error: "Server misconfigured" }, 500);
  }

  let body: unknown = null;
  const rawText = await req.text();
  if (rawText.trim()) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return diagJsonResponse({ error: "Invalid JSON body" }, 400);
    }
  }

  const parsed = parseDiagGuidRequest(body);
  if (!parsed.ok) {
    return diagJsonResponse({ error: parsed.error }, parsed.status);
  }

  const supabaseAdmin = createServiceRoleClient(supabaseUrl, serviceRoleKey);

  // Read-only: select only. Never update/insert/delete/rpc.
  const { data: rows, error: selectError } = await supabaseAdmin
    .from("post_media")
    .select("bunny_video_id, width, height")
    .in("bunny_video_id", parsed.guids);

  if (selectError) {
    console.error(`${LOG_PREFIX} post_media select failed`);
    return diagJsonResponse({ error: "Lookup failed" }, 500);
  }

  const pgByGuid = new Map<
    string,
    { width: number | null; height: number | null }
  >();
  for (const row of rows ?? []) {
    const guid =
      typeof row.bunny_video_id === "string" ? row.bunny_video_id.trim() : "";
    if (!guid) continue;
    const width =
      typeof row.width === "number" && Number.isFinite(row.width)
        ? row.width
        : null;
    const height =
      typeof row.height === "number" && Number.isFinite(row.height)
        ? row.height
        : null;
    pgByGuid.set(guid.toLowerCase(), { width, height });
  }

  const videos = [];
  for (const guid of parsed.guids) {
    const pg = pgByGuid.get(guid.toLowerCase()) ?? {
      width: null,
      height: null,
    };
    const bunny = await fetchBunnyCodedMeta(
      bunnyLibraryId,
      bunnyApiKey,
      guid,
    );
    if (!bunny.ok) {
      videos.push(
        buildDiagVideoRow({
          bunnyGuid: guid,
          codedWidth: null,
          codedHeight: null,
          rotation: null,
          postgresWidth: pg.width,
          postgresHeight: pg.height,
          bunnyFetchOk: false,
        }),
      );
      continue;
    }
    videos.push(
      buildDiagVideoRow({
        bunnyGuid: guid,
        codedWidth: bunny.codedWidth,
        codedHeight: bunny.codedHeight,
        rotation: bunny.rotation,
        postgresWidth: pg.width,
        postgresHeight: pg.height,
        bunnyFetchOk: true,
      }),
    );
  }

  console.info(
    `${LOG_PREFIX} ok count=${videos.length} corrections=${
      videos.filter((v) => v.requiresCorrection).length
    }`,
  );

  return diagJsonResponse({ ok: true, videos }, 200);
});
