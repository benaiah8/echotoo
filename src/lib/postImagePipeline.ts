/**
 * Decode / resize / encode pipeline shared by create-post and (on native) avatar uploads.
 */

import { isNativeApp } from "./storage/utils/capacitorDetection";
import { convertHeicWithNativePlugin } from "./nativeHeicFile";
import {
  acceptEncodedBlob,
  encodePreferredWebpOrJpeg,
} from "./imageEncodeIntegrity";

const LOG = "[PostImagePipeline]";

/** Tunable output for {@link normalizeImageForUploadWithPolicy}. */
export type ImageNormalizePolicy = {
  maxEdgePx: number;
  webpQuality: number;
  jpegQuality: number;
};

/** Single place to tune post-image output (feed / create UX). */
export const POST_IMAGE_POLICY: ImageNormalizePolicy = {
  /** Longest edge after normalization (px). */
  maxEdgePx: 1600,
  /** WebP encoder quality (0–1). */
  webpQuality: 0.74,
  /** JPEG fallback quality (0–1). */
  jpegQuality: 0.78,
};

/** Extensions commonly produced by phone cameras / galleries (lowercase, with dot). */
const IMAGE_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".bmp",
  ".heic",
  ".heif",
  ".avif",
]);

/** Obvious non-images — reject even if MIME is wrong. */
const BLOCKED_EXTENSIONS = new Set([
  ".pdf",
  ".exe",
  ".zip",
  ".apk",
  ".mp4",
  ".mov",
  ".webm",
  ".mkv",
]);

function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  if (i < 0) return "";
  return name.slice(i).toLowerCase();
}

const HEIC_EXTENSIONS = new Set([".heic", ".heif"]);
const HEIC_MIME_TYPES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

/** HEIC/HEIF by MIME or extension. Other images, including JPEG, are not included. */
export function isHeicOrHeifImageFile(file: File): boolean {
  const type = (file.type || "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (HEIC_MIME_TYPES.has(type)) return true;
  return HEIC_EXTENSIONS.has(extensionOf(file.name || ""));
}

/** Mapped by {@link mapMediaUploadError} to the existing processing toast. */
const HEIC_UNSAFE_DECODE_ERROR = "Could not process HEIC image";

/**
 * Conservative acceptance for create-post picks: real images, including empty MIME + known ext.
 */
export function isProbablyPostImageFile(file: File): boolean {
  const t = (file.type || "").trim().toLowerCase();
  const ext = extensionOf(file.name || "");

  if (BLOCKED_EXTENSIONS.has(ext)) {
    console.log(LOG, "rejected blocked extension", { name: file.name, ext });
    return false;
  }

  if (t.startsWith("video/")) {
    console.log(LOG, "rejected video mime", { name: file.name, type: t });
    return false;
  }

  if (t.startsWith("image/")) {
    console.log(LOG, "accepted file (image/*)", { name: file.name, type: t });
    return true;
  }

  if (
    t === "" ||
    t === "application/octet-stream" ||
    t === "binary/octet-stream"
  ) {
    if (ext && IMAGE_EXTENSIONS.has(ext)) {
      console.log(LOG, "accepted file (empty/octet MIME + image ext)", {
        name: file.name,
        ext,
      });
      return true;
    }
    console.log(LOG, "rejected empty MIME without image extension", {
      name: file.name,
    });
    return false;
  }

  console.log(LOG, "rejected non-image MIME", { name: file.name, type: t });
  return false;
}

export type NormalizedPostImage = {
  blob: Blob;
  contentType: string;
  /** Without leading dot, for storage path */
  extension: string;
  /** Final encoded pixel size (after long-edge resize). Present after normalize. */
  width?: number;
  height?: number;
};

/**
 * Decode with optional resize during decode (reduces peak memory when supported).
 */
async function decodeToBitmapResized(
  file: File,
  policy: ImageNormalizePolicy
): Promise<ImageBitmap> {
  const { maxEdgePx } = policy;
  let source = file;
  if (isHeicOrHeifImageFile(file) && isNativeApp()) {
    source = await convertHeicWithNativePlugin(file, maxEdgePx);
  }

  if (typeof createImageBitmap === "function") {
    try {
      // Single-axis resize preserves aspect ratio (both width+height would distort).
      const bmp = await createImageBitmap(source, {
        resizeWidth: maxEdgePx,
        resizeQuality: "high",
      });
      console.log(LOG, "decode via createImageBitmap (resized)", {
        w: bmp.width,
        h: bmp.height,
      });
      return bmp;
    } catch (e) {
      if (isHeicOrHeifImageFile(source)) {
        console.warn(LOG, "createImageBitmap resized failed for HEIC/HEIF", e);
        throw new Error(HEIC_UNSAFE_DECODE_ERROR);
      }
      console.warn(
        LOG,
        "createImageBitmap resized failed, trying full decode",
        e
      );
    }

    try {
      const bmp = await createImageBitmap(source);
      console.log(
        LOG,
        "decode via createImageBitmap (full, will scale in canvas)"
      );
      return bmp;
    } catch (e) {
      console.warn(LOG, "createImageBitmap full failed, img fallback", e);
    }
  }

  if (isHeicOrHeifImageFile(source)) {
    throw new Error(HEIC_UNSAFE_DECODE_ERROR);
  }

  return decodeViaImgElement(source);
}

async function decodeViaImgElement(file: File): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file);
  try {
    const bmp = await new Promise<ImageBitmap>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          createImageBitmap(img).then(resolve, reject);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error("Image load failed"));
      img.src = url;
    });
    console.log(LOG, "decode fallback: <img> + createImageBitmap", {
      w: bmp.width,
      h: bmp.height,
    });
    return bmp;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function scaleDimensions(
  width: number,
  height: number,
  maxEdge: number
): { w: number; h: number } {
  const long = Math.max(width, height);
  if (long <= maxEdge) return { w: width, h: height };
  const scale = maxEdge / long;
  return {
    w: Math.max(1, Math.round(width * scale)),
    h: Math.max(1, Math.round(height * scale)),
  };
}

type CanvasLike = OffscreenCanvas | HTMLCanvasElement;

function isOffscreenCanvasAvailable(): boolean {
  return typeof OffscreenCanvas !== "undefined";
}

async function canvasToBlob(
  canvas: CanvasLike,
  mime: string,
  quality: number
): Promise<Blob | null> {
  try {
    if (canvas instanceof OffscreenCanvas) {
      return await canvas.convertToBlob({ type: mime, quality });
    }
    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), mime, quality);
    });
  } catch {
    return null;
  }
}

async function encodeBitmap(
  bitmap: ImageBitmap,
  policy: ImageNormalizePolicy
): Promise<{
  blob: Blob;
  mime: string;
  extension: string;
  width: number;
  height: number;
}> {
  const { maxEdgePx, webpQuality, jpegQuality } = policy;
  const { w, h } = scaleDimensions(bitmap.width, bitmap.height, maxEdgePx);

  const draw = (canvas: CanvasLike) => {
    const ctx = canvas.getContext("2d") as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx || !("drawImage" in ctx)) throw new Error("No 2d context");
    ctx.drawImage(bitmap, 0, 0, w, h);
  };

  const encodeOn = async (
    makeCanvas: () => CanvasLike | null,
    mime: "image/webp" | "image/jpeg",
    quality: number,
    label: string,
  ): Promise<Blob | null> => {
    const canvas = makeCanvas();
    if (!canvas) return null;
    try {
      draw(canvas);
      const blob = await canvasToBlob(canvas, mime, quality);
      if (blob && blob.size > 0) {
        console.log(LOG, label, { bytes: blob.size, mime, type: blob.type });
      }
      return blob;
    } catch (e) {
      console.warn(LOG, `${label} failed`, e);
      return null;
    }
  };

  const encoded = await encodePreferredWebpOrJpeg({
    webpQuality,
    jpegQuality,
    jpegExtension: "jpeg",
    encode: async (mime, quality) => {
      const requested = mime === "image/webp" ? "webp" : "jpeg";
      const offscreen = await encodeOn(
        () => (isOffscreenCanvasAvailable() ? new OffscreenCanvas(w, h) : null),
        mime,
        quality,
        `encoded ${mime} (OffscreenCanvas)`,
      );
      if (await acceptEncodedBlob(offscreen, requested)) return offscreen;
      if (typeof document === "undefined") return null;
      return encodeOn(
        () => {
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          return canvas;
        },
        mime,
        quality,
        `encoded ${mime} (HTMLCanvas)`,
      );
    },
  });

  return {
    blob: encoded.blob,
    mime: encoded.contentType,
    extension: encoded.extension,
    width: w,
    height: h,
  };
}

/**
 * HEIC/HEIF only: bounded decode, then a JPEG file for croppers and previews.
 * Other images are returned unchanged. A failed resize is not retried at full resolution.
 */
export async function normalizeHeicOrHeifToBoundedJpeg(
  file: File,
  policy: ImageNormalizePolicy,
): Promise<File> {
  if (!isHeicOrHeifImageFile(file)) return file;
  if (isNativeApp()) {
    return convertHeicWithNativePlugin(file, policy.maxEdgePx);
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await decodeToBitmapResized(file, policy);
    const blob = await encodeBoundedJpeg(bitmap, policy);
    const stem = (file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${stem}.jpg`, { type: "image/jpeg" });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === HEIC_UNSAFE_DECODE_ERROR
    ) {
      throw error;
    }
    throw new Error(HEIC_UNSAFE_DECODE_ERROR);
  } finally {
    try {
      bitmap?.close();
    } catch {
      /* ignore */
    }
  }
}

async function encodeBoundedJpeg(
  bitmap: ImageBitmap,
  policy: ImageNormalizePolicy,
): Promise<Blob> {
  const { w, h } = scaleDimensions(bitmap.width, bitmap.height, policy.maxEdgePx);
  const draw = (canvas: CanvasLike) => {
    const ctx = canvas.getContext("2d") as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx || !("drawImage" in ctx)) throw new Error("No 2d context");
    ctx.drawImage(bitmap, 0, 0, w, h);
  };

  if (isOffscreenCanvasAvailable()) {
    try {
      const canvas = new OffscreenCanvas(w, h);
      draw(canvas);
      const blob = await acceptEncodedBlob(
        await canvasToBlob(canvas, "image/jpeg", policy.jpegQuality),
        "jpeg",
      );
      if (blob && blob.size > 0) return blob;
    } catch (error) {
      console.warn(LOG, "HEIC JPEG OffscreenCanvas encode failed", error);
    }
  }

  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    draw(canvas);
    const blob = await acceptEncodedBlob(
      await canvasToBlob(canvas, "image/jpeg", policy.jpegQuality),
      "jpeg",
    );
    if (blob && blob.size > 0) return blob;
  }

  throw new Error(HEIC_UNSAFE_DECODE_ERROR);
}

/**
 * Normalize a user-selected file to a small upload-ready blob (WebP preferred, JPEG fallback).
 */
export async function normalizeImageForUploadWithPolicy(
  file: File,
  policy: ImageNormalizePolicy
): Promise<NormalizedPostImage> {
  if (!isProbablyPostImageFile(file)) {
    throw new Error("Not a supported image file");
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await decodeToBitmapResized(file, policy);
    const { blob, mime, extension, width, height } = await encodeBitmap(
      bitmap,
      policy,
    );
    return {
      blob,
      contentType: mime,
      extension,
      width,
      height,
    };
  } finally {
    try {
      bitmap?.close();
    } catch {
      /* ignore */
    }
  }
}
