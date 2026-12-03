import { beforeEach, describe, expect, it, vi } from "vitest";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { EchoPhotoNormalize } from "../plugins/echoPhotoNormalize";
import { convertHeicWithNativePlugin } from "./nativeHeicFile";

vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Filesystem: {
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
    getUri: vi.fn(async () => ({ uri: "file:///cache/source.heic" })),
    readFile: vi.fn(async () => ({ data: btoa("\xff\xd8\xff\xd9") })),
    deleteFile: vi.fn(async () => undefined),
  },
}));

vi.mock("../plugins/echoPhotoNormalize", () => ({
  EchoPhotoNormalize: {
    normalize: vi.fn(),
  },
}));

const normalize = vi.mocked(EchoPhotoNormalize.normalize);
const deleteFile = vi.mocked(Filesystem.deleteFile);

function heic(): File {
  return new File([new Uint8Array([1, 2, 3])], "shot.heic", {
    type: "image/heic",
  });
}

beforeEach(() => {
  normalize.mockReset();
  deleteFile.mockClear();
  vi.mocked(Filesystem.writeFile).mockClear();
});

describe("convertHeicWithNativePlugin", () => {
  it("returns a bounded JPEG and deletes both temporary files", async () => {
    normalize.mockResolvedValue({
      uri: "file:///cache/out.jpg",
      path: "/cache/out.jpg",
      mimeType: "image/jpeg",
      width: 900,
      height: 1200,
      sizeBytes: 148003,
    });
    const file = await convertHeicWithNativePlugin(heic(), 1200);
    expect(file.type).toBe("image/jpeg");
    expect(file.name).toBe("shot.jpg");
    expect(normalize).toHaveBeenCalledWith({
      sourcePath: "file:///cache/source.heic",
      maxEdgePx: 1200,
      jpegQuality: 92,
    });
    expect(Math.max(900, 1200)).toBeLessThanOrEqual(1200);
    expect(deleteFile).toHaveBeenCalledWith({
      path: expect.stringContaining("echo-photo-normalize-src/"),
      directory: Directory.Cache,
    });
    expect(deleteFile).toHaveBeenCalledWith({ path: "file:///cache/out.jpg" });
  });

  it("deletes the source file when native conversion fails", async () => {
    normalize.mockRejectedValue(new Error("decode_failed"));
    await expect(convertHeicWithNativePlugin(heic(), 1200)).rejects.toThrow(
      "Could not process HEIC image",
    );
    expect(deleteFile).toHaveBeenCalledTimes(1);
    expect(deleteFile).not.toHaveBeenCalledWith({
      path: "file:///cache/out.jpg",
    });
  });

  it("rejects an unbounded result and still deletes the output", async () => {
    normalize.mockResolvedValue({
      uri: "file:///cache/out.jpg",
      path: "/cache/out.jpg",
      mimeType: "image/jpeg",
      width: 4000,
      height: 3000,
      sizeBytes: 100,
    });
    await expect(convertHeicWithNativePlugin(heic(), 1200)).rejects.toThrow(
      "Could not process HEIC image",
    );
    expect(deleteFile).toHaveBeenCalledWith({ path: "file:///cache/out.jpg" });
  });
});
