import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EchoPhotoNormalizeWeb } from "../plugins/echoPhotoNormalize/web";
import { validateEchoPhotoNormalizeOptions } from "../plugins/echoPhotoNormalize/validateOptions";

function read(relative: string): string {
  return readFileSync(join(process.cwd(), relative), "utf8");
}

describe("EchoPhotoNormalize options", () => {
  it("requires an app path, a bounded edge, and a JPEG quality", () => {
    expect(validateEchoPhotoNormalizeOptions(undefined)).toMatch(/sourcePath/);
    expect(
      validateEchoPhotoNormalizeOptions({
        sourcePath: "file:///cache/a.heic",
        maxEdgePx: 0,
        jpegQuality: 92,
      }),
    ).toMatch(/maxEdgePx/);
    expect(
      validateEchoPhotoNormalizeOptions({
        sourcePath: "file:///cache/a.heic",
        maxEdgePx: 1200,
        jpegQuality: 101,
      }),
    ).toMatch(/jpegQuality/);
    expect(
      validateEchoPhotoNormalizeOptions({
        sourcePath: "file:///cache/a.heic",
        maxEdgePx: 1200,
        jpegQuality: 92,
      }),
    ).toBeNull();
  });

  it("does not convert on web", async () => {
    const web = new EchoPhotoNormalizeWeb();
    await expect(
      web.normalize({
        sourcePath: "file:///cache/a.heic",
        maxEdgePx: 1200,
        jpegQuality: 92,
      }),
    ).rejects.toMatchObject({ code: "not_implemented" });
  });
});

describe("EchoPhotoNormalize stays isolated", () => {
  it("registers on Android and iOS without removing Google sign-in", () => {
    const main = read("android/app/src/main/java/com/experience/app/MainActivity.java");
    expect(main).toContain("registerPlugin(EchoPhotoNormalizePlugin.class)");
    expect(main.indexOf("registerPlugin(EchoPhotoNormalizePlugin.class)")).toBeGreaterThan(
      main.indexOf("registerPlugin(EchoVideoPreparePlugin.class)"),
    );
    expect(main.indexOf("registerPlugin(EchoPhotoNormalizePlugin.class)")).toBeLessThan(
      main.indexOf("super.onCreate"),
    );

    const view = read("ios/App/App/MyViewController.swift");
    expect(view).toContain("bridge?.registerPluginInstance(EchoPhotoNormalizePlugin())");

    const project = read("ios/App/App.xcodeproj/project.pbxproj");
    expect(project).toContain("EchoPhotoNormalizePlugin.swift in Sources");
    expect(project).toContain("EchoPhotoNormalizeEngine.swift in Sources");
    expect(project).toContain('productName = GoogleSignIn;');
    expect(project).toContain("https://github.com/google/GoogleSignIn-iOS.git");
    expect(project).toContain("E7A11B012DB1000100A10001 /* GoogleSignIn in Frameworks */");
  });

  it("uses bounded native decoders and does not enter upload flows", () => {
    const android = read(
      "android/app/src/main/java/com/experience/app/echophoto/EchoPhotoNormalizeEngine.java",
    );
    expect(android).toContain("ImageDecoder.decodeBitmap");
    expect(android).toContain("decoder.setTargetSize");
    expect(android).toContain("inSampleSize");
    expect(android).toContain("inJustDecodeBounds = true");
    expect(android).not.toContain("decodeFile(source.getAbsolutePath())");
    expect(android).toContain("VERSION_CODES.P");

    const ios = read("ios/App/App/plugins/EchoPhotoNormalize/EchoPhotoNormalizeEngine.swift");
    expect(ios).toContain("CGImageSourceCreateThumbnailAtIndex");
    expect(ios).toContain("kCGImageSourceThumbnailMaxPixelSize");
    expect(ios).toContain("kCGImageSourceCreateThumbnailWithTransform");
    expect(ios).toContain("brandIsHeif");
    expect(ios).not.toContain("encoding: .ascii");
    expect(ios).not.toContain("UIImage(data:");

    const pipeline = read("src/lib/postImagePipeline.ts");
    const provider = read("src/components/create/CreatePostMediaProvider.tsx");
    const profile = read("src/hooks/useProfilePhotoAddPipeline.ts");
    expect(pipeline).toContain("convertHeicWithNativePlugin");
    expect(provider).not.toContain("EchoPhotoNormalize");
    expect(profile).toContain("normalizeHeicOrHeifToBoundedJpeg");
    expect(profile).not.toContain("EchoPhotoNormalize");

    const diagnostic = read("src/lib/devEchoPhotoNormalize.ts");
    expect(diagnostic).not.toContain("prepareImageForUpload");
    expect(diagnostic).not.toContain("uploadImage");
    const logged = diagnostic.slice(
      diagnostic.indexOf("console.info(LOG"),
      diagnostic.indexOf("return report"),
    );
    expect(logged).toContain("mimeType: report.mimeType");
    expect(logged).not.toContain("path");
    expect(logged).not.toContain("uri");
  });
});
