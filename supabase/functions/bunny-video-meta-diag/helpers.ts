/**
 * Temporary operator-only Bunny orientation diagnostic helpers.
 * Read-only — never mutates Postgres.
 */

import { toBunnyVideoPresentationSize } from "../bunny-stream-webhook/helpers.ts";

export const LOG_PREFIX = "[bunny-video-meta-diag]";

/** Hard allowlist — temporary diagnostic only. */
export const APPROVED_BUNNY_VIDEO_GUIDS: readonly string[] = [
  "81908e10-746b-4013-a894-9daf0be06660",
  "49f32535-fc0d-4906-bfc0-174e3ffde44b",
  "a284174f-66ac-4eba-82a7-86e1605da698",
] as const;

const APPROVED_SET = new Set(
  APPROVED_BUNNY_VIDEO_GUIDS.map((g) => g.toLowerCase()),
);

/** Operator CORS: no wildcard origin. */
export const diagCorsHeaders: Record<string, string> = {
  "Access-Control-Allow-Headers":
    "authorization, content-type, x-internal-push-secret, x-client-info, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function diagJsonResponse(
  body: Record<string, unknown>,
  status: number,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...diagCorsHeaders,
      "Content-Type": "application/json",
    },
  });
}

export function isApprovedBunnyVideoGuid(guid: string): boolean {
  const trimmed = guid.trim().toLowerCase();
  return trimmed.length > 0 && APPROVED_SET.has(trimmed);
}

/**
 * Parse request body. Empty / omitted guids → all approved.
 * Rejects any GUID outside the allowlist.
 */
export function parseDiagGuidRequest(
  body: unknown,
):
  | { ok: true; guids: string[] }
  | { ok: false; error: string; status: number } {
  if (body == null || body === "") {
    return { ok: true, guids: [...APPROVED_BUNNY_VIDEO_GUIDS] };
  }
  if (typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid JSON body", status: 400 };
  }
  const record = body as Record<string, unknown>;
  if (!("guids" in record) || record.guids == null) {
    return { ok: true, guids: [...APPROVED_BUNNY_VIDEO_GUIDS] };
  }
  if (!Array.isArray(record.guids)) {
    return { ok: false, error: "guids must be an array", status: 400 };
  }
  if (record.guids.length === 0) {
    return { ok: false, error: "guids must not be empty", status: 400 };
  }
  const out: string[] = [];
  for (const raw of record.guids) {
    if (typeof raw !== "string" || !raw.trim()) {
      return { ok: false, error: "Invalid guid entry", status: 400 };
    }
    const guid = raw.trim();
    if (!isApprovedBunnyVideoGuid(guid)) {
      return { ok: false, error: "GUID not approved for diagnostic", status: 403 };
    }
    const canonical =
      APPROVED_BUNNY_VIDEO_GUIDS.find(
        (g) => g.toLowerCase() === guid.toLowerCase(),
      ) ?? guid;
    if (!out.includes(canonical)) out.push(canonical);
  }
  return { ok: true, guids: out };
}

export function extractBunnyCodedSizeAndRotation(
  video: Record<string, unknown>,
): {
  codedWidth: number | null;
  codedHeight: number | null;
  rotation: number | null;
} {
  const widthRaw = video.width;
  const codedWidth =
    typeof widthRaw === "number" && Number.isFinite(widthRaw) && widthRaw > 0
      ? Math.round(widthRaw)
      : null;

  const heightRaw = video.height;
  const codedHeight =
    typeof heightRaw === "number" && Number.isFinite(heightRaw) && heightRaw > 0
      ? Math.round(heightRaw)
      : null;

  const rotationRaw = video.rotation;
  const rotation =
    typeof rotationRaw === "number" && Number.isFinite(rotationRaw)
      ? Math.trunc(rotationRaw)
      : null;

  return { codedWidth, codedHeight, rotation };
}

export function dimensionsRequireCorrection(
  presentationWidth: number | null,
  presentationHeight: number | null,
  postgresWidth: number | null,
  postgresHeight: number | null,
): boolean {
  if (
    presentationWidth == null ||
    presentationHeight == null ||
    postgresWidth == null ||
    postgresHeight == null
  ) {
    return false;
  }
  return (
    presentationWidth !== postgresWidth ||
    presentationHeight !== postgresHeight
  );
}

export type DiagVideoRow = {
  bunnyGuid: string;
  codedWidth: number | null;
  codedHeight: number | null;
  rotation: number | null;
  presentationWidth: number | null;
  presentationHeight: number | null;
  postgresWidth: number | null;
  postgresHeight: number | null;
  requiresCorrection: boolean;
  bunnyFetchOk: boolean;
};

export function buildDiagVideoRow(options: {
  bunnyGuid: string;
  codedWidth: number | null;
  codedHeight: number | null;
  rotation: number | null;
  postgresWidth: number | null;
  postgresHeight: number | null;
  bunnyFetchOk: boolean;
}): DiagVideoRow {
  const { width: presentationWidth, height: presentationHeight } =
    toBunnyVideoPresentationSize(
      options.codedWidth,
      options.codedHeight,
      options.rotation,
    );
  return {
    bunnyGuid: options.bunnyGuid,
    codedWidth: options.codedWidth,
    codedHeight: options.codedHeight,
    rotation: options.rotation,
    presentationWidth,
    presentationHeight,
    postgresWidth: options.postgresWidth,
    postgresHeight: options.postgresHeight,
    requiresCorrection: dimensionsRequireCorrection(
      presentationWidth,
      presentationHeight,
      options.postgresWidth,
      options.postgresHeight,
    ),
    bunnyFetchOk: options.bunnyFetchOk,
  };
}

/** Source-contract: handler must never call mutating PostgREST verbs. */
export function sourceContainsDatabaseWrite(source: string): boolean {
  return (
    /\.update\s*\(/.test(source) ||
    /\.insert\s*\(/.test(source) ||
    /\.upsert\s*\(/.test(source) ||
    /\.delete\s*\(/.test(source) ||
    /\.rpc\s*\(/.test(source)
  );
}
