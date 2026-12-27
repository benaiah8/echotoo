/**
 * Inspect actual encoder output. Requesting a MIME type does not guarantee
 * that canvas.toBlob / convertToBlob produced that format.
 */

export type RasterImageFormat = "jpeg" | "png" | "webp";

export type EncodedRasterLabels = {
  format: RasterImageFormat;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  extension: "jpg" | "jpeg" | "png" | "webp";
};

const JPEG_MIME = "image/jpeg" as const;
const PNG_MIME = "image/png" as const;
const WEBP_MIME = "image/webp" as const;

export function sniffRasterImageFormat(
  bytes: Uint8Array,
): RasterImageFormat | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

export async function readBlobPrefix(
  blob: Blob,
  length = 16,
): Promise<Uint8Array> {
  const slice = blob.slice(0, Math.max(0, length));
  return new Uint8Array(await slice.arrayBuffer());
}

export async function inspectEncodedImageBlob(blob: Blob): Promise<{
  format: RasterImageFormat | null;
  bytes: Uint8Array;
}> {
  const bytes = await readBlobPrefix(blob);
  return { format: sniffRasterImageFormat(bytes), bytes };
}

export function contentTypeForRasterFormat(
  format: RasterImageFormat,
): EncodedRasterLabels["contentType"] {
  if (format === "jpeg") return JPEG_MIME;
  if (format === "png") return PNG_MIME;
  return WEBP_MIME;
}

export function labelsForUploadFormat(
  format: "jpeg" | "webp",
  jpegExtension: "jpg" | "jpeg" = "jpeg",
): { contentType: "image/jpeg" | "image/webp"; extension: string } {
  if (format === "webp") {
    return { contentType: WEBP_MIME, extension: "webp" };
  }
  return { contentType: JPEG_MIME, extension: jpegExtension };
}

export function blobWithContentType(blob: Blob, contentType: string): Blob {
  if ((blob.type || "").toLowerCase() === contentType) return blob;
  return blob.slice(0, blob.size, contentType);
}

/**
 * Accept an encoder blob only when its bytes match the requested format.
 * A WebP request that produced PNG or JPEG is not accepted as WebP.
 */
export async function acceptEncodedBlob(
  blob: Blob | null | undefined,
  requested: RasterImageFormat,
): Promise<Blob | null> {
  if (!blob || blob.size <= 0) return null;
  const { format } = await inspectEncodedImageBlob(blob);
  if (format !== requested) return null;
  return blobWithContentType(blob, contentTypeForRasterFormat(requested));
}

export async function labelledUploadBlob(
  blob: Blob,
  jpegExtension: "jpg" | "jpeg" = "jpeg",
): Promise<{
  blob: Blob;
  contentType: "image/jpeg" | "image/webp";
  extension: string;
} | null> {
  const { format } = await inspectEncodedImageBlob(blob);
  if (format !== "jpeg" && format !== "webp") return null;
  const labels = labelsForUploadFormat(format, jpegExtension);
  return {
    blob: blobWithContentType(blob, labels.contentType),
    contentType: labels.contentType,
    extension: labels.extension,
  };
}

export async function encodePreferredWebpOrJpeg(options: {
  encode: (
    mime: "image/webp" | "image/jpeg",
    quality: number,
  ) => Promise<Blob | null>;
  webpQuality: number;
  jpegQuality: number;
  jpegExtension?: "jpg" | "jpeg";
}): Promise<{
  blob: Blob;
  contentType: "image/jpeg" | "image/webp";
  extension: string;
  format: "jpeg" | "webp";
}> {
  const jpegExtension = options.jpegExtension ?? "jpeg";
  let webpBlob: Blob | null = null;
  try {
    webpBlob = await acceptEncodedBlob(
      await options.encode(WEBP_MIME, options.webpQuality),
      "webp",
    );
  } catch {
    webpBlob = null;
  }
  if (webpBlob) {
    return {
      blob: webpBlob,
      contentType: WEBP_MIME,
      extension: "webp",
      format: "webp",
    };
  }

  let jpegBlob: Blob | null = null;
  try {
    jpegBlob = await acceptEncodedBlob(
      await options.encode(JPEG_MIME, options.jpegQuality),
      "jpeg",
    );
  } catch {
    jpegBlob = null;
  }
  if (jpegBlob) {
    return {
      blob: jpegBlob,
      contentType: JPEG_MIME,
      extension: jpegExtension,
      format: "jpeg",
    };
  }

  throw new Error("Could not encode image (WebP and JPEG both failed)");
}
