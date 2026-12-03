import { Directory, Filesystem } from "@capacitor/filesystem";
import { EchoPhotoNormalize } from "../plugins/echoPhotoNormalize";

const SOURCE_DIR = "echo-photo-normalize-src";
/** Intermediate quality. Surface WebP/JPEG policies still perform the final encode. */
export const NATIVE_HEIC_INTERMEDIATE_JPEG_QUALITY = 92;
const HEIC_ERROR = "Could not process HEIC image";

/**
 * Writes a HEIC/HEIF file into app cache, converts it with EchoPhotoNormalize,
 * and returns a bounded JPEG. Temp files are removed on success and failure.
 */
export async function convertHeicWithNativePlugin(
  file: File,
  maxEdgePx: number,
): Promise<File> {
  const sourceName = `${SOURCE_DIR}/source-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.heic`;
  let outputUri: string | null = null;
  try {
    await Filesystem.mkdir({
      path: SOURCE_DIR,
      directory: Directory.Cache,
      recursive: true,
    }).catch(() => undefined);
    await Filesystem.writeFile({
      path: sourceName,
      directory: Directory.Cache,
      data: await blobToBase64(file),
    });
    const source = await Filesystem.getUri({
      path: sourceName,
      directory: Directory.Cache,
    });
    const result = await EchoPhotoNormalize.normalize({
      sourcePath: source.uri,
      maxEdgePx,
      jpegQuality: NATIVE_HEIC_INTERMEDIATE_JPEG_QUALITY,
    });
    outputUri = result.uri;
    const jpeg = await Filesystem.readFile({ path: result.uri });
    const encoded = typeof jpeg.data === "string" ? jpeg.data : "";
    const longEdge = Math.max(result.width, result.height);
    if (
      !encoded.startsWith("/9j/") ||
      result.mimeType !== "image/jpeg" ||
      result.width < 1 ||
      result.height < 1 ||
      result.sizeBytes < 1 ||
      longEdge > maxEdgePx
    ) {
      throw new Error(HEIC_ERROR);
    }
    const stem = (file.name || "photo").replace(/\.[^.]+$/, "") || "photo";
    return new File([base64ToBytes(encoded)], `${stem}.jpg`, {
      type: "image/jpeg",
    });
  } catch (error) {
    if (error instanceof Error && error.message === HEIC_ERROR) throw error;
    throw new Error(HEIC_ERROR);
  } finally {
    await Filesystem.deleteFile({
      path: sourceName,
      directory: Directory.Cache,
    }).catch(() => undefined);
    if (outputUri) {
      await Filesystem.deleteFile({ path: outputUri }).catch(() => undefined);
    }
  }
}

async function blobToBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 4096;
  for (let index = 0; index < bytes.length; index += chunk) {
    const slice = bytes.subarray(index, index + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
