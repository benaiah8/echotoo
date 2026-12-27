/**
 * New public media uploads keep unique object identity and a seven-day
 * cacheControl. Private messaging uploads stay on their existing path.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("immutable public media cache metadata", () => {
  const upload = read("src/api/services/mediaUpload.ts");
  const dm = read("src/api/services/dmImage.ts");
  const img = read("src/lib/img.ts");

  it("sets seven-day cacheControl only on the public media upload helper", () => {
    expect(upload).toContain(
      'export const PUBLIC_MEDIA_CACHE_CONTROL_SECONDS = "604800"'
    );
    expect(upload).toContain("cacheControl: PUBLIC_MEDIA_CACHE_CONTROL_SECONDS");
    expect(upload).toContain("upsert: false");
    expect(upload).toContain(
      "const path = `${opts.userId}/${opts.kind}/${createRandomUuid()}."
    );
    expect(upload).toContain(
      "const path = `${opts.userId}/post/${createRandomUuid()}.${extension}`"
    );
    expect(upload).toContain(
      "const path = `${opts.userId}/avatar/${createRandomUuid()}.${safeExt}`"
    );
  });

  it("keeps public delivery on getPublicUrl and leaves DM uploads unchanged", () => {
    expect(img).toContain("supabase.storage.from(bucket).getPublicUrl(path)");
    expect(dm).toContain('const BUCKET = "dm-images"');
    expect(dm).toContain("uploadToSignedUrl");
    expect(dm).toContain("upsert: false");
    expect(dm).not.toContain("604800");
    expect(dm).not.toContain("PUBLIC_MEDIA_CACHE_CONTROL_SECONDS");
  });
});
