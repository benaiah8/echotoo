/**
 * Domain association hosting + production well-known documents.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

const PLAY_SHA =
  "6F:D3:16:26:EC:26:0B:77:30:DF:40:F5:99:06:17:4E:B6:BB:D9:BD:43:14:89:43:FB:8B:08:78:6B:7C:85:2E";
const UPLOAD_SHA =
  "E4:7E:F9:3C:64:36:2D:98:D1:F4:52:77:CF:EF:F2:60:A1:C7:10:5D:33:DB:00:0C:72:EB:34:56:0E:20:86:51";

describe("deep link domain association hosting (source)", () => {
  it("vercel.json sets JSON Content-Type for well-known association paths", () => {
    const vercel = JSON.parse(read("vercel.json")) as {
      headers?: Array<{
        source: string;
        headers: Array<{ key: string; value: string }>;
      }>;
      rewrites?: Array<{ source: string; destination: string }>;
    };

    const sources = (vercel.headers ?? []).map((h) => h.source);
    expect(sources).toContain("/.well-known/assetlinks.json");
    expect(sources).toContain("/.well-known/apple-app-site-association");

    for (const entry of vercel.headers ?? []) {
      if (
        entry.source === "/.well-known/assetlinks.json" ||
        entry.source === "/.well-known/apple-app-site-association"
      ) {
        const ct = entry.headers.find((h) => h.key === "Content-Type");
        expect(ct?.value).toMatch(/^application\/json/);
      }
    }

    const spa = (vercel.rewrites ?? []).find(
      (r) =>
        r.destination.includes("index.html") && r.source.includes("(?!.*")
    );
    expect(spa?.source).toContain("(?!.*\\.)");
  });

  it("ships production assetlinks.json with package and both fingerprints", () => {
    const path = join(root, "public/.well-known/assetlinks.json");
    expect(existsSync(path)).toBe(true);
    const raw = readFileSync(path, "utf8");
    expect(raw).not.toContain("REPLACE_");
    const parsed = JSON.parse(raw) as Array<{
      relation: string[];
      target: {
        namespace: string;
        package_name: string;
        sha256_cert_fingerprints: string[];
      };
    }>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0].relation).toEqual([
      "delegate_permission/common.handle_all_urls",
    ]);
    expect(parsed[0].target.namespace).toBe("android_app");
    expect(parsed[0].target.package_name).toBe("com.echotoo.app");
    expect(parsed[0].target.sha256_cert_fingerprints).toEqual([
      PLAY_SHA,
      UPLOAD_SHA,
    ]);
  });

  it("ships production apple-app-site-association with Team ID and paths", () => {
    const path = join(root, "public/.well-known/apple-app-site-association");
    expect(existsSync(path)).toBe(true);
    const raw = readFileSync(path, "utf8");
    expect(raw).not.toContain("REPLACE_");
    const parsed = JSON.parse(raw) as {
      applinks: {
        apps: unknown[];
        details: Array<{ appID: string; paths: string[] }>;
      };
    };
    expect(parsed.applinks.apps).toEqual([]);
    expect(parsed.applinks.details).toHaveLength(1);
    expect(parsed.applinks.details[0].appID).toBe(
      "44CMWATQBG.com.echotoo.app"
    );
    expect(parsed.applinks.details[0].paths).toEqual([
      "/hangout/*",
      "/experience/*",
    ]);
  });

  it("keeps templates outside public/ and documents canonical host", () => {
    const doc = read("docs/deep-links/DOMAIN_ASSOCIATION.md");
    expect(doc).toContain("www.echotoo.com");
    expect(doc).toContain("com.echotoo.app");
    expect(
      existsSync(
        join(root, "docs/deep-links/templates/assetlinks.json.example")
      )
    ).toBe(true);
    expect(
      existsSync(
        join(
          root,
          "docs/deep-links/templates/apple-app-site-association.example"
        )
      )
    ).toBe(true);
  });
});
