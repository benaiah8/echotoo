/**
 * HEIC/HEIF must not fall through to a full-resolution decode.
 * JPEG / PNG / WebP keep the existing fallback.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fileToBitmap } from "./imageTools";
import { mapMediaUploadError } from "./mapMediaUploadError";
import { PROFILE_PHOTO_IMAGE_POLICY } from "./prepareImageForUpload";
import {
  isHeicOrHeifImageFile,
  normalizeHeicOrHeifToBoundedJpeg,
  normalizeImageForUploadWithPolicy,
  POST_IMAGE_POLICY,
} from "./postImagePipeline";

type BitmapCall = { options?: ImageBitmapOptions };

const originalCreate = globalThis.createImageBitmap;
const originalOffscreen = globalThis.OffscreenCanvas;

function imageFile(name: string, type: string): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

function installCreateImageBitmap(options?: {
  failResize?: boolean;
}): BitmapCall[] {
  const calls: BitmapCall[] = [];
  globalThis.createImageBitmap = (async (
    _source: ImageBitmapSource,
    init?: ImageBitmapOptions,
  ) => {
    calls.push({ options: init });
    if (init && "resizeWidth" in init && options?.failResize) {
      throw new Error("resized decode unsupported");
    }
    return {
      width: init?.resizeWidth ?? 4000,
      height: 3000,
      close() {},
    } as ImageBitmap;
  }) as typeof createImageBitmap;
  return calls;
}

afterEach(() => {
  globalThis.createImageBitmap = originalCreate;
  globalThis.OffscreenCanvas = originalOffscreen;
  vi.restoreAllMocks();
});

function installJpegCanvas(): Array<{
  width: number;
  height: number;
  quality: number;
  type: string;
}> {
  const encoded: Array<{
    width: number;
    height: number;
    quality: number;
    type: string;
  }> = [];
  class FakeOffscreenCanvas {
    width: number;
    height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
    getContext() {
      return { drawImage() {} };
    }
    convertToBlob(options: { type: string; quality: number }) {
      encoded.push({
        width: this.width,
        height: this.height,
        quality: options.quality,
        type: options.type,
      });
      const bytes =
        options.type === "image/jpeg"
          ? new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(28).fill(0)])
          : options.type === "image/webp"
            ? new Uint8Array([
                0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
                ...new Array(20).fill(0),
              ])
            : new Uint8Array(32);
      return Promise.resolve(new Blob([bytes], { type: options.type }));
    }
  }
  globalThis.OffscreenCanvas = FakeOffscreenCanvas as unknown as typeof OffscreenCanvas;
  return encoded;
}

describe("isHeicOrHeifImageFile", () => {
  it("matches HEIC and HEIF MIME types and extensions", () => {
    expect(isHeicOrHeifImageFile(imageFile("a.jpg", "image/heic"))).toBe(true);
    expect(isHeicOrHeifImageFile(imageFile("a.jpg", "image/heif"))).toBe(true);
    expect(
      isHeicOrHeifImageFile(imageFile("a.jpg", "image/heic-sequence")),
    ).toBe(true);
    expect(
      isHeicOrHeifImageFile(imageFile("a.jpg", "image/heif-sequence; charset=binary")),
    ).toBe(true);
    expect(isHeicOrHeifImageFile(imageFile("photo.HEIC", ""))).toBe(true);
    expect(isHeicOrHeifImageFile(imageFile("photo.heif", "application/octet-stream"))).toBe(
      true,
    );
  });

  it("does not treat JPEG, PNG, or WebP as HEIC", () => {
    expect(isHeicOrHeifImageFile(imageFile("a.jpg", "image/jpeg"))).toBe(false);
    expect(isHeicOrHeifImageFile(imageFile("a.png", "image/png"))).toBe(false);
    expect(isHeicOrHeifImageFile(imageFile("a.webp", "image/webp"))).toBe(false);
    expect(isHeicOrHeifImageFile(imageFile("a.jpg", ""))).toBe(false);
  });
});

describe("normalizeImageForUploadWithPolicy HEIC safety", () => {
  it("uses resized decode when it succeeds and does not full-decode", async () => {
    const calls = installCreateImageBitmap();
    const file = imageFile("shot.heic", "image/heic");
    await expect(
      normalizeImageForUploadWithPolicy(file, POST_IMAGE_POLICY),
    ).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.options).toMatchObject({
      resizeWidth: POST_IMAGE_POLICY.maxEdgePx,
      resizeQuality: "high",
    });
  });

  it("stops when resized HEIC/HEIF decode fails", async () => {
    const cases = [
      imageFile("shot.heic", "image/heic"),
      imageFile("shot.heif", "image/heif"),
      imageFile("shot.HEIC", ""),
      imageFile("shot.heif", "application/octet-stream"),
    ];
    for (const file of cases) {
      const calls = installCreateImageBitmap({ failResize: true });
      await expect(
        normalizeImageForUploadWithPolicy(file, POST_IMAGE_POLICY),
      ).rejects.toThrow("Could not process HEIC image");
      expect(calls).toHaveLength(1);
      expect(calls[0]?.options).toMatchObject({
        resizeWidth: POST_IMAGE_POLICY.maxEdgePx,
      });
    }
  });

  it("still full-decodes JPEG, PNG, and WebP when resized decode fails", async () => {
    const files = [
      imageFile("a.jpg", "image/jpeg"),
      imageFile("a.png", "image/png"),
      imageFile("a.webp", "image/webp"),
    ];
    for (const file of files) {
      const calls = installCreateImageBitmap({ failResize: true });
      await expect(
        normalizeImageForUploadWithPolicy(file, POST_IMAGE_POLICY),
      ).rejects.toThrow();
      expect(calls.map((call) => call.options)).toEqual([
        { resizeWidth: 1600, resizeQuality: "high" },
        undefined,
      ]);
    }
  });

  it("keeps the post WebP and JPEG quality policy", () => {
    expect(POST_IMAGE_POLICY).toEqual({
      maxEdgePx: 1600,
      webpQuality: 0.74,
      jpegQuality: 0.78,
    });
  });
});

describe("fileToBitmap HEIC safety", () => {
  it("resized HEIC decode does not continue into a full decode", async () => {
    const calls = installCreateImageBitmap();
    const bmp = await fileToBitmap(imageFile("shot.heic", "image/heic"), 1200);
    expect(bmp.width).toBe(1200);
    expect(calls).toEqual([
      { options: { resizeWidth: 1200, resizeQuality: "high" } },
    ]);
  });

  it("failed resized HEIC decode throws the existing processing error", async () => {
    const calls = installCreateImageBitmap({ failResize: true });
    const err = await fileToBitmap(
      imageFile("shot.heif", ""),
      1200,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe("Could not process HEIC image");
    expect(mapMediaUploadError(err, "post")).toBe(
      "This image could not be processed. Please try another image.",
    );
    expect(mapMediaUploadError(err, "avatar")).toBe(
      "This image could not be processed. Please try another image.",
    );
    expect(calls).toHaveLength(1);
  });

  it("leaves an existing post draft and profile photos in place when processing throws", () => {
    const provider = readFileSync(
      join(process.cwd(), "src/components/create/CreatePostMediaProvider.tsx"),
      "utf8",
    );
    const norm = provider.indexOf('prepareImageForUpload(file, "post")');
    const persist = provider.indexOf("persistDraftImage", norm);
    expect(provider.slice(norm, persist)).toContain("continue;");
    expect(provider).toContain('markJobError(id, normErr, "normalization failed"');

    const profile = readFileSync(
      join(process.cwd(), "src/hooks/useProfilePhotoAddPipeline.ts"),
      "utf8",
    );
    const upload = profile.indexOf("await uploadPreparedProfilePhoto");
    const publish = profile.indexOf("onPhotosChangedRef.current?.", upload);
    expect(upload).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(upload);
    expect(profile.slice(upload, publish)).not.toContain("onPhotosChangedRef");

    const acquisition = readFileSync(
      join(process.cwd(), "src/lib/mediaAcquisition.ts"),
      "utf8",
    );
    const mixed = acquisition.slice(
      acquisition.indexOf("export async function pickMediaFromLibrary"),
      acquisition.indexOf("export async function recordVideoFromCamera"),
    );
    expect(mixed).not.toContain("NATIVE_GALLERY_PROCESSING");
  });

  it("JPEG, PNG, WebP, and GIF skip HEIC conversion", async () => {
    const calls = installCreateImageBitmap();
    const files = [
      imageFile("a.jpg", "image/jpeg"),
      imageFile("a.png", "image/png"),
      imageFile("a.webp", "image/webp"),
      imageFile("a.gif", "image/gif"),
    ];
    for (const file of files) {
      const out = await normalizeHeicOrHeifToBoundedJpeg(
        file,
        PROFILE_PHOTO_IMAGE_POLICY,
      );
      expect(out).toBe(file);
    }
    expect(calls).toHaveLength(0);
  });

  it("converts HEIC and HEIF to a long-edge-bounded JPEG", async () => {
    const calls = installCreateImageBitmap();
    const encoded = installJpegCanvas();
    const heic = await normalizeHeicOrHeifToBoundedJpeg(
      imageFile("photo.HEIC", "image/heic"),
      PROFILE_PHOTO_IMAGE_POLICY,
    );
    const heif = await normalizeHeicOrHeifToBoundedJpeg(
      imageFile("photo.heif", "image/heif-sequence"),
      PROFILE_PHOTO_IMAGE_POLICY,
    );
    expect(heic.type).toBe("image/jpeg");
    expect(heic.name).toBe("photo.jpg");
    expect(heif.type).toBe("image/jpeg");
    expect(heif.name).toBe("photo.jpg");
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.options?.resizeWidth === 1200)).toBe(true);
    expect(calls.some((call) => call.options === undefined)).toBe(false);
    expect(encoded).toEqual([
      { width: 480, height: 1200, quality: 0.82, type: "image/jpeg" },
      { width: 480, height: 1200, quality: 0.82, type: "image/jpeg" },
    ]);
  });

  it("does not full-decode when bounded HEIC conversion fails", async () => {
    const calls = installCreateImageBitmap({ failResize: true });
    await expect(
      normalizeHeicOrHeifToBoundedJpeg(
        imageFile("shot.heic", "image/heic"),
        PROFILE_PHOTO_IMAGE_POLICY,
      ),
    ).rejects.toThrow("Could not process HEIC image");
    expect(calls).toEqual([
      { options: { resizeWidth: 1200, resizeQuality: "high" } },
    ]);
  });

  it("uses the same helper on profile add and replace, and not on post prepare", () => {
    const helper = readFileSync(
      join(process.cwd(), "src/lib/postImagePipeline.ts"),
      "utf8",
    );
    const helperBody = helper.slice(
      helper.indexOf("export async function normalizeHeicOrHeifToBoundedJpeg"),
      helper.indexOf("async function encodeBoundedJpeg"),
    );
    expect(helperBody).not.toMatch(/isIOS|isCapacitor|getPlatform|android/i);

    const profile = readFileSync(
      join(process.cwd(), "src/hooks/useProfilePhotoAddPipeline.ts"),
      "utf8",
    );
    const open = profile.slice(
      profile.indexOf("const openCropForFile"),
      profile.indexOf("const beginPhotoOp"),
    );
    expect(open.indexOf("normalizeHeicOrHeifToBoundedJpeg")).toBeGreaterThan(-1);
    expect(open.indexOf("normalizeHeicOrHeifToBoundedJpeg")).toBeLessThan(
      open.indexOf("URL.createObjectURL"),
    );
    expect(open).toContain("PROFILE_PHOTO_IMAGE_POLICY");
    expect(open).not.toMatch(/isIOS|getPlatform/);

    const screen = readFileSync(
      join(process.cwd(), "src/components/profile/FullScreenProfileCreation.tsx"),
      "utf8",
    );
    const replace = screen.slice(
      screen.indexOf("const openReplaceCropForFile"),
      screen.indexOf("const publishIdentityRow"),
    );
    expect(replace.indexOf("normalizeHeicOrHeifToBoundedJpeg")).toBeGreaterThan(-1);
    expect(replace.indexOf("normalizeHeicOrHeifToBoundedJpeg")).toBeLessThan(
      replace.indexOf("URL.createObjectURL"),
    );
    expect(replace).toContain("mapMediaUploadError(err, \"avatar\")");
    expect(replace).toContain("resetReplacePhotoSession()");

    const provider = readFileSync(
      join(process.cwd(), "src/components/create/CreatePostMediaProvider.tsx"),
      "utf8",
    );
    expect(provider).not.toContain("normalizeHeicOrHeifToBoundedJpeg");
    expect(provider).toContain('prepareImageForUpload(file, "post")');

    const edit = readFileSync(
      join(process.cwd(), "src/components/profile/EditProfileModal.tsx"),
      "utf8",
    );
    const uploadAt = edit.indexOf("await uploadImage(");
    const avatarAt = edit.indexOf("setAvatarUrl(result)", uploadAt);
    const catchAt = edit.indexOf("} catch", avatarAt);
    expect(uploadAt).toBeGreaterThan(-1);
    expect(avatarAt).toBeGreaterThan(uploadAt);
    const catchBody = edit.slice(catchAt, edit.indexOf("} finally", catchAt));
    expect(catchBody).toContain("mapMediaUploadError(err, \"avatar\")");
    expect(catchBody).not.toContain("setAvatarUrl");

    expect(PROFILE_PHOTO_IMAGE_POLICY).toEqual({
      maxEdgePx: 1200,
      webpQuality: 0.82,
      jpegQuality: 0.82,
    });
  });

  it("JPEG still uses the unresized createImageBitmap path", async () => {
    const calls = installCreateImageBitmap();
    const bmp = await fileToBitmap(imageFile("a.jpg", "image/jpeg"));
    expect(bmp.width).toBe(4000);
    expect(calls).toEqual([{ options: undefined }]);
  });
});
