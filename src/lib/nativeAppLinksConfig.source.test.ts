import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("native App Links / Universal Links config", () => {
  it("iOS entitlements keep push + Apple Sign In and add www applinks", () => {
    const entitlements = read("ios/App/App/App.entitlements");
    expect(entitlements).toContain("aps-environment");
    expect(entitlements).toContain("production");
    expect(entitlements).toContain("com.apple.developer.applesignin");
    expect(entitlements).toContain("com.apple.developer.associated-domains");
    expect(entitlements).toContain("applinks:www.echotoo.com");
    expect(entitlements).not.toContain("applinks:echotoo.com");
  });

  it("documents the Android HTTPS intent-filter for reapply", () => {
    const doc = read("docs/deep-links/NATIVE_APP_LINKS.md");
    expect(doc).toContain('android:autoVerify="true"');
    expect(doc).toContain('android:host="www.echotoo.com"');
    expect(doc).toContain('android:pathPrefix="/hangout/"');
    expect(doc).toContain('android:pathPrefix="/experience/"');
    expect(doc).toContain("com.echotoo.app://auth/callback");
    expect(doc).toContain("android/app/src/main/AndroidManifest.xml");
    expect(doc).toContain("gitignored");
  });

  it("AndroidManifest has HTTPS App Links and preserves OAuth when present locally", () => {
    const manifestPath = join(
      root,
      "android/app/src/main/AndroidManifest.xml"
    );
    if (!existsSync(manifestPath)) {
      // android/ is gitignored — skip on machines without a local project
      expect(existsSync(manifestPath)).toBe(false);
      return;
    }
    const manifest = readFileSync(manifestPath, "utf8");
    expect(manifest).toContain('android:scheme="com.echotoo.app"');
    expect(manifest).toContain('android:host="auth"');
    expect(manifest).toContain('android:pathPrefix="/callback"');
    expect(manifest).toContain('android:autoVerify="true"');
    expect(manifest).toContain('android:scheme="https"');
    expect(manifest).toContain('android:host="www.echotoo.com"');
    expect(manifest).toContain('android:pathPrefix="/hangout/"');
    expect(manifest).toContain('android:pathPrefix="/experience/"');

    const gradle = read("android/app/build.gradle");
    expect(gradle).toContain('applicationId "com.echotoo.app"');
  });
});
