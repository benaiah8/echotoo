import { authorizeInternalPushRequest } from "../_shared/push/edgeAuth.ts";
import {
  APPROVED_BUNNY_VIDEO_GUIDS,
  buildDiagVideoRow,
  diagCorsHeaders,
  dimensionsRequireCorrection,
  extractBunnyCodedSizeAndRotation,
  isApprovedBunnyVideoGuid,
  parseDiagGuidRequest,
  sourceContainsDatabaseWrite,
} from "./helpers.ts";

Deno.test("unauthorized request rejected by internal auth helper", () => {
  const req = new Request("https://example.test/bunny-video-meta-diag", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (authorizeInternalPushRequest(req, "service-role-test-key")) {
    throw new Error("expected unauthorized without secret/bearer");
  }
});

Deno.test("unauthorized allowlist rejects unknown GUID", () => {
  const parsed = parseDiagGuidRequest({
    guids: ["00000000-0000-0000-0000-000000000000"],
  });
  if (parsed.ok) throw new Error("expected reject");
  if (parsed.status !== 403) throw new Error("expected 403");
});

Deno.test("only approved GUIDs accepted; empty body uses all three", () => {
  const all = parseDiagGuidRequest(null);
  if (!all.ok) throw new Error("expected ok");
  if (all.guids.length !== 3) throw new Error("expected three guids");
  for (const g of APPROVED_BUNNY_VIDEO_GUIDS) {
    if (!isApprovedBunnyVideoGuid(g)) throw new Error(`missing ${g}`);
  }
  const one = parseDiagGuidRequest({
    guids: [APPROVED_BUNNY_VIDEO_GUIDS[0]],
  });
  if (!one.ok || one.guids.length !== 1) {
    throw new Error("expected single approved guid");
  }
});

Deno.test("rotation 90/270 swaps dimensions", () => {
  const r90 = buildDiagVideoRow({
    bunnyGuid: APPROVED_BUNNY_VIDEO_GUIDS[0]!,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 90,
    postgresWidth: 1920,
    postgresHeight: 1080,
    bunnyFetchOk: true,
  });
  if (r90.presentationWidth !== 1080 || r90.presentationHeight !== 1920) {
    throw new Error("expected 90 swap");
  }
  if (!r90.requiresCorrection) throw new Error("expected correction vs PG");

  const r270 = buildDiagVideoRow({
    bunnyGuid: APPROVED_BUNNY_VIDEO_GUIDS[0]!,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 270,
    postgresWidth: 1080,
    postgresHeight: 1920,
    bunnyFetchOk: true,
  });
  if (r270.presentationWidth !== 1080 || r270.presentationHeight !== 1920) {
    throw new Error("expected 270 swap");
  }
  if (r270.requiresCorrection) throw new Error("PG already matches");
});

Deno.test("rotation 0/180 preserves dimensions", () => {
  for (const rotation of [0, 180]) {
    const row = buildDiagVideoRow({
      bunnyGuid: APPROVED_BUNNY_VIDEO_GUIDS[2]!,
      codedWidth: 480,
      codedHeight: 854,
      rotation,
      postgresWidth: 480,
      postgresHeight: 854,
      bunnyFetchOk: true,
    });
    if (row.presentationWidth !== 480 || row.presentationHeight !== 854) {
      throw new Error(`expected preserve for rotation ${rotation}`);
    }
    if (row.requiresCorrection) throw new Error("unexpected correction");
  }
});

Deno.test("missing/invalid rotation handled safely (no invented swap)", () => {
  const missing = extractBunnyCodedSizeAndRotation({
    width: 1920,
    height: 1080,
  });
  if (missing.rotation !== null) throw new Error("expected null rotation");

  const row = buildDiagVideoRow({
    bunnyGuid: APPROVED_BUNNY_VIDEO_GUIDS[1]!,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: null,
    postgresWidth: 1920,
    postgresHeight: 1080,
    bunnyFetchOk: true,
  });
  if (row.presentationWidth !== 1920 || row.presentationHeight !== 1080) {
    throw new Error("null rotation must not swap");
  }
  if (row.requiresCorrection) throw new Error("no correction when equal");
});

Deno.test("negative rotation -90 normalizes to swap", () => {
  const row = buildDiagVideoRow({
    bunnyGuid: APPROVED_BUNNY_VIDEO_GUIDS[0]!,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: -90,
    postgresWidth: 1920,
    postgresHeight: 1080,
    bunnyFetchOk: true,
  });
  if (row.presentationWidth !== 1080 || row.presentationHeight !== 1920) {
    throw new Error("expected -90 → 270 swap");
  }
});

Deno.test("CORS headers have no wildcard origin", () => {
  if (diagCorsHeaders["Access-Control-Allow-Origin"] === "*") {
    throw new Error("wildcard CORS forbidden");
  }
  if ("Access-Control-Allow-Origin" in diagCorsHeaders) {
    throw new Error("diagnostic must not set Allow-Origin");
  }
});

Deno.test("dimensionsRequireCorrection false when any side missing", () => {
  if (dimensionsRequireCorrection(1080, 1920, null, 1080)) {
    throw new Error("expected false when PG incomplete");
  }
});

Deno.test("source write detector flags mutating PostgREST calls", () => {
  if (!sourceContainsDatabaseWrite("await db.from('x').update({a:1})")) {
    throw new Error("expected update detection");
  }
  if (sourceContainsDatabaseWrite('await db.from("post_media").select("width")')) {
    throw new Error("select must not count as write");
  }
});
