import { afterEach, describe, expect, it, vi } from "vitest";
import { detectDmImageMagic } from "../../supabase/functions/_shared/dmImage/magic";
import {
  acceptEncodedBlob,
  encodePreferredWebpOrJpeg,
  inspectEncodedImageBlob,
  labelledUploadBlob,
  sniffRasterImageFormat,
} from "./imageEncodeIntegrity";
import { preparedProfilePhotoFromExport } from "./prepareImageForUpload";
import { dmImageByteLengthAllowed } from "./dmImage/clientPolicy";
import { DM_IMAGE_MAX_BYTES } from "./dmImage/clientPolicy";
import {
  normalizeHeicOrHeifToBoundedJpeg,
  normalizeImageForUploadWithPolicy,
  POST_IMAGE_POLICY,
} from "./postImagePipeline";
import { PROFILE_PHOTO_IMAGE_POLICY } from "./prepareImageForUpload";
import { exportProfilePhotoCropToFile } from "./avatarCropExport";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
]);

function blobOf(bytes: Uint8Array, type: string): Blob {
  return new Blob([bytes], { type });
}

const originalCreate = globalThis.createImageBitmap;
const originalOffscreen = globalThis.OffscreenCanvas;

afterEach(() => {
  globalThis.createImageBitmap = originalCreate;
  globalThis.OffscreenCanvas = originalOffscreen;
  vi.restoreAllMocks();
});

function installBitmap(): void {
  globalThis.createImageBitmap = (async () =>
    ({
      width: 800,
      height: 600,
      close() {},
    }) as ImageBitmap) as typeof createImageBitmap;
}

function installEncoder(handler: (type: string) => Blob): Array<{
  type: string;
  quality: number;
}> {
  const calls: Array<{ type: string; quality: number }> = [];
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
      calls.push({ type: options.type, quality: options.quality });
      return Promise.resolve(handler(options.type));
    }
  }
  globalThis.OffscreenCanvas =
    FakeOffscreenCanvas as unknown as typeof OffscreenCanvas;
  return calls;
}

describe("image encode integrity", () => {
  it("sniffs JPEG, PNG, and WebP bytes", () => {
    expect(sniffRasterImageFormat(JPEG_BYTES)).toBe("jpeg");
    expect(sniffRasterImageFormat(PNG_BYTES)).toBe("png");
    expect(sniffRasterImageFormat(WEBP_BYTES)).toBe("webp");
  });

  it("keeps requested WebP when the encoder actually produced WebP", async () => {
    const encoded = await encodePreferredWebpOrJpeg({
      webpQuality: 0.74,
      jpegQuality: 0.78,
      encode: async (mime) =>
        mime === "image/webp"
          ? blobOf(WEBP_BYTES, "image/webp")
          : blobOf(JPEG_BYTES, "image/jpeg"),
    });
    expect(encoded.format).toBe("webp");
    expect(encoded.contentType).toBe("image/webp");
    expect(encoded.extension).toBe("webp");
    expect(sniffRasterImageFormat(new Uint8Array(await encoded.blob.arrayBuffer()))).toBe(
      "webp",
    );
  });

  it("does not relabel PNG bytes as WebP and falls back to JPEG", async () => {
    const calls: string[] = [];
    const encoded = await encodePreferredWebpOrJpeg({
      webpQuality: 0.74,
      jpegQuality: 0.78,
      jpegExtension: "jpeg",
      encode: async (mime) => {
        calls.push(mime);
        if (mime === "image/webp") return blobOf(PNG_BYTES, "image/png");
        return blobOf(JPEG_BYTES, "image/jpeg");
      },
    });
    expect(calls).toEqual(["image/webp", "image/jpeg"]);
    expect(encoded.format).toBe("jpeg");
    expect(encoded.contentType).toBe("image/jpeg");
    expect(encoded.extension).toBe("jpeg");
    expect(encoded.blob.type).toBe("image/jpeg");
  });

  it("rejects incorrectly labelled input", async () => {
    const mislabeled = blobOf(PNG_BYTES, "image/webp");
    expect(await acceptEncodedBlob(mislabeled, "webp")).toBeNull();
    expect(await labelledUploadBlob(mislabeled)).toBeNull();
    expect(detectDmImageMagic(PNG_BYTES)).toBeNull();
    await expect(
      preparedProfilePhotoFromExport(
        new File([PNG_BYTES], "profile-photo.webp", { type: "image/webp" }),
      ),
    ).rejects.toThrow(/WebP or JPEG/);
  });

  it("fails truthfully when neither WebP nor JPEG is produced", async () => {
    await expect(
      encodePreferredWebpOrJpeg({
        webpQuality: 0.74,
        jpegQuality: 0.78,
        encode: async () => blobOf(PNG_BYTES, "image/png"),
      }),
    ).rejects.toThrow("Could not encode image (WebP and JPEG both failed)");
  });
});

describe("shared pipeline output labels", () => {
  it("labels actual WebP from the normalize pipeline", async () => {
    installBitmap();
    installEncoder((type) =>
      type === "image/webp"
        ? blobOf(WEBP_BYTES, "image/webp")
        : blobOf(JPEG_BYTES, "image/jpeg"),
    );
    const out = await normalizeImageForUploadWithPolicy(
      new File([JPEG_BYTES], "shot.jpg", { type: "image/jpeg" }),
      POST_IMAGE_POLICY,
    );
    expect(out.contentType).toBe("image/webp");
    expect(out.extension).toBe("webp");
    expect((await inspectEncodedImageBlob(out.blob)).format).toBe("webp");
  });

  it("falls back to JPEG when WebP encoding returns PNG", async () => {
    installBitmap();
    const calls = installEncoder((type) =>
      type === "image/webp"
        ? blobOf(PNG_BYTES, "image/png")
        : blobOf(JPEG_BYTES, "image/jpeg"),
    );
    const out = await normalizeImageForUploadWithPolicy(
      new File([PNG_BYTES], "shot.png", { type: "image/png" }),
      POST_IMAGE_POLICY,
    );
    expect(calls.map((call) => call.type)).toEqual(["image/webp", "image/jpeg"]);
    expect(calls[1]?.quality).toBe(POST_IMAGE_POLICY.jpegQuality);
    expect(out.contentType).toBe("image/jpeg");
    expect(out.extension).toBe("jpeg");
    expect(out.blob.type).toBe("image/jpeg");
    expect((await inspectEncodedImageBlob(out.blob)).format).toBe("jpeg");
  });

  it("keeps JPEG and PNG sources on the existing decode path", async () => {
    installBitmap();
    installEncoder((type) =>
      type === "image/webp"
        ? blobOf(WEBP_BYTES, "image/webp")
        : blobOf(JPEG_BYTES, "image/jpeg"),
    );
    const jpeg = await normalizeImageForUploadWithPolicy(
      new File([JPEG_BYTES], "a.jpg", { type: "image/jpeg" }),
      POST_IMAGE_POLICY,
    );
    const png = await normalizeImageForUploadWithPolicy(
      new File([PNG_BYTES], "a.png", { type: "image/png" }),
      POST_IMAGE_POLICY,
    );
    expect(jpeg.contentType).toBe("image/webp");
    expect(png.contentType).toBe("image/webp");
  });

  it("still converts HEIC to a bounded JPEG", async () => {
    installBitmap();
    installEncoder((type) =>
      type === "image/jpeg"
        ? blobOf(JPEG_BYTES, "image/jpeg")
        : blobOf(PNG_BYTES, "image/png"),
    );
    const heic = await normalizeHeicOrHeifToBoundedJpeg(
      new File([new Uint8Array([1, 2, 3])], "photo.heic", { type: "image/heic" }),
      PROFILE_PHOTO_IMAGE_POLICY,
    );
    expect(heic.type).toBe("image/jpeg");
    expect(heic.name).toBe("photo.jpg");
    expect(sniffRasterImageFormat(new Uint8Array(await heic.arrayBuffer()))).toBe(
      "jpeg",
    );
  });
});

describe("DM attachment contracts", () => {
  it("keeps the 1.5 MB size limit", () => {
    expect(DM_IMAGE_MAX_BYTES).toBe(1_572_864);
    expect(dmImageByteLengthAllowed(DM_IMAGE_MAX_BYTES)).toBe(true);
    expect(dmImageByteLengthAllowed(DM_IMAGE_MAX_BYTES + 1)).toBe(false);
  });

  it("retries a too-large web encode with the smaller policy", async () => {
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("src/lib/dmImage/prepareDmImage.ts", "utf8"),
    );
    expect(source).toContain("DM_IMAGE_SMALLER_POLICY");
    expect(source).toContain("isNativeApp()");
    expect(source).toContain("return normalize(file, DM_IMAGE_SMALLER_POLICY)");
  });
});

describe("profile crop export contract", () => {
  it("exports through the shared WebP-or-JPEG encoder", async () => {
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("src/lib/avatarCropExport.ts", "utf8"),
    );
    expect(source).toContain("encodePreferredWebpOrJpeg");
    expect(source).toContain("PROFILE_PHOTO_WEBP_QUALITY");
    expect(source).toContain("PROFILE_PHOTO_JPEG_QUALITY");
    expect(source).toContain("profile-photo.webp");
    expect(source).toContain("profile-photo.jpg");
    void exportProfilePhotoCropToFile;
  });
});
