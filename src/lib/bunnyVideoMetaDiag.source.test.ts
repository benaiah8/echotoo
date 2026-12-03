/**
 * Source contracts for temporary bunny-video-meta-diag Edge Function.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("bunny-video-meta-diag source contracts", () => {
  const index = read("supabase/functions/bunny-video-meta-diag/index.ts");
  const helpers = read("supabase/functions/bunny-video-meta-diag/helpers.ts");
  const fetchSrc = read("supabase/functions/bunny-video-meta-diag/bunnyFetch.ts");
  const config = read("supabase/config.toml");

  it("uses internal operator auth before Bunny/DB access", () => {
    expect(index).toContain("authorizeInternalPushRequest");
    const authIdx = index.indexOf("authorizeInternalPushRequest");
    const bunnyIdx = index.indexOf("fetchBunnyCodedMeta");
    const selectIdx = index.indexOf('.from("post_media")');
    expect(authIdx).toBeGreaterThan(-1);
    expect(authIdx).toBeLessThan(bunnyIdx);
    expect(authIdx).toBeLessThan(selectIdx);
  });

  it("allowlists only the three approved GUIDs", () => {
    expect(helpers).toContain("81908e10-746b-4013-a894-9daf0be06660");
    expect(helpers).toContain("49f32535-fc0d-4906-bfc0-174e3ffde44b");
    expect(helpers).toContain("a284174f-66ac-4eba-82a7-86e1605da698");
  });

  it("reuses toBunnyVideoPresentationSize and does not invent rotation", () => {
    expect(helpers).toContain("toBunnyVideoPresentationSize");
    expect(helpers).not.toContain("aspect ratio alone");
  });

  it("performs read-only select and no PostgREST writes", () => {
    expect(index).toContain('.select("bunny_video_id, width, height")');
    expect(index).not.toMatch(/\.update\s*\(/);
    expect(index).not.toMatch(/\.insert\s*\(/);
    expect(index).not.toMatch(/\.upsert\s*\(/);
    expect(index).not.toMatch(/\.delete\s*\(/);
    expect(index).not.toMatch(/\.rpc\s*\(/);
  });

  it("does not expose secrets or wildcard CORS", () => {
    expect(index).not.toContain("BUNNY_STREAM_API_KEY}");
    expect(fetchSrc).not.toContain("console.log(apiKey");
    expect(helpers).not.toContain('Access-Control-Allow-Origin": "*"');
    expect(helpers).not.toContain("Access-Control-Allow-Origin");
  });

  it("is registered as temporary verify_jwt=false with in-handler auth", () => {
    expect(config).toContain("[functions.bunny-video-meta-diag]");
    expect(config).toMatch(
      /\[functions\.bunny-video-meta-diag\][\s\S]*?verify_jwt = false/,
    );
  });
});
