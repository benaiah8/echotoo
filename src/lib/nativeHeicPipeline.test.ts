import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ on: false }));
const convert = vi.hoisted(() => vi.fn());

vi.mock("./storage/utils/capacitorDetection", () => ({
  isNativeApp: () => native.on,
}));

vi.mock("./nativeHeicFile", () => ({
  convertHeicWithNativePlugin: (...args: unknown[]) => convert(...args),
}));

import {
  normalizeHeicOrHeifToBoundedJpeg,
  normalizeImageForUploadWithPolicy,
  POST_IMAGE_POLICY,
} from "./postImagePipeline";

function imageFile(name: string, type: string): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

function jpegFile(): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "shot.jpg", {
    type: "image/jpeg",
  });
}

beforeEach(() => {
  native.on = false;
  convert.mockReset();
  globalThis.createImageBitmap = vi.fn(async () => {
    throw new Error("webview cannot decode");
  }) as typeof createImageBitmap;
});

describe("native HEIC upload integration", () => {
  it("sends HEIC through the native converter once, then the existing JPEG decoder", async () => {
    native.on = true;
    const converted = jpegFile();
    convert.mockResolvedValue(converted);
    const seen: File[] = [];
    globalThis.createImageBitmap = vi.fn(async (file: ImageBitmapSource) => {
      seen.push(file as File);
      throw new Error("encode unavailable in test");
    }) as typeof createImageBitmap;

    await expect(
      normalizeImageForUploadWithPolicy(
        imageFile("1000013379.heic", "image/heic"),
        POST_IMAGE_POLICY,
      ),
    ).rejects.toThrow();

    expect(convert).toHaveBeenCalledTimes(1);
    expect(convert).toHaveBeenCalledWith(expect.any(File), 1600);
    expect(seen[0]).toBe(converted);
    expect(seen.some((file) => file.type === "image/heic")).toBe(false);
  });

  it("does not decode the original HEIC in the WebView when native conversion fails", async () => {
    native.on = true;
    convert.mockRejectedValue(new Error("Could not process HEIC image"));
    const bitmap = vi.fn();
    globalThis.createImageBitmap = bitmap as typeof createImageBitmap;
    await expect(
      normalizeImageForUploadWithPolicy(
        imageFile("shot.heif", "image/heif"),
        POST_IMAGE_POLICY,
      ),
    ).rejects.toThrow("Could not process HEIC image");
    expect(bitmap).not.toHaveBeenCalled();
    expect(convert).toHaveBeenCalledTimes(1);
  });

  it("gives the profile cropper the native JPEG without a second conversion", async () => {
    native.on = true;
    const converted = jpegFile();
    convert.mockResolvedValue(converted);
    const bitmap = vi.fn();
    globalThis.createImageBitmap = bitmap as typeof createImageBitmap;
    const file = await normalizeHeicOrHeifToBoundedJpeg(
      imageFile("photo.HEIC", "image/heic"),
      { maxEdgePx: 1200, webpQuality: 0.82, jpegQuality: 0.82 },
    );
    expect(file).toBe(converted);
    expect(file.type).toBe("image/jpeg");
    expect(convert).toHaveBeenCalledTimes(1);
    expect(convert).toHaveBeenCalledWith(expect.any(File), 1200);
    expect(bitmap).not.toHaveBeenCalled();
  });

  it("does not convert JPEG, PNG, WebP, or GIF", async () => {
    native.on = true;
    const bitmap = vi.fn(async () => {
      throw new Error("stop");
    });
    globalThis.createImageBitmap = bitmap as typeof createImageBitmap;
    for (const file of [
      imageFile("a.jpg", "image/jpeg"),
      imageFile("a.png", "image/png"),
      imageFile("a.webp", "image/webp"),
      imageFile("a.gif", "image/gif"),
    ]) {
      await expect(
        normalizeImageForUploadWithPolicy(file, POST_IMAGE_POLICY),
      ).rejects.toThrow();
    }
    expect(convert).not.toHaveBeenCalled();
  });

  it("keeps the web HEIC failure on the resized WebView decode", async () => {
    native.on = false;
    const calls: Array<ImageBitmapOptions | undefined> = [];
    globalThis.createImageBitmap = vi.fn(
      async (_file: ImageBitmapSource, options?: ImageBitmapOptions) => {
        calls.push(options);
        if (options && "resizeWidth" in options) {
          throw new Error("resized decode unsupported");
        }
        return { width: 4000, height: 3000, close() {} } as ImageBitmap;
      },
    ) as typeof createImageBitmap;
    await expect(
      normalizeImageForUploadWithPolicy(
        imageFile("shot.heic", "image/heic"),
        POST_IMAGE_POLICY,
      ),
    ).rejects.toThrow("Could not process HEIC image");
    expect(convert).not.toHaveBeenCalled();
    expect(calls).toEqual([{ resizeWidth: 1600, resizeQuality: "high" }]);
  });

  it("does not run the native converter again for an already normalized JPEG", async () => {
    native.on = true;
    const converted = jpegFile();
    convert.mockResolvedValue(converted);
    globalThis.createImageBitmap = vi.fn(async () => {
      throw new Error("stop");
    }) as typeof createImageBitmap;
    await expect(
      normalizeImageForUploadWithPolicy(
        imageFile("shot.heic", "image/heic"),
        POST_IMAGE_POLICY,
      ),
    ).rejects.toThrow();
    await expect(
      normalizeImageForUploadWithPolicy(converted, POST_IMAGE_POLICY),
    ).rejects.toThrow();
    expect(convert).toHaveBeenCalledTimes(1);
  });
});
