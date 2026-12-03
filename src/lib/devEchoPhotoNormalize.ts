/**
 * Temporary device diagnostic for EchoPhotoNormalize.
 * Does not upload, crop, or change a profile. Call from the WebView console:
 *   const input = document.createElement("input");
 *   input.type = "file";
 *   input.accept = "image/heic,image/heif,.heic,.heif";
 *   input.onchange = () => {
 *     const file = input.files?.[0];
 *     if (file) void window.__echotooDevHeicNormalize?.(file);
 *   };
 *   input.click();
 * The console line contains MIME type, dimensions, and byte size only.
 */
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { EchoPhotoNormalize } from "../plugins/echoPhotoNormalize";

const LOG = "[EchoPhotoNormalize DEV]";
const SOURCE_DIR = "echo-photo-normalize-src";

export type EchoPhotoNormalizeDiagnosticReport =
  | {
      ok: true;
      mimeType: "image/jpeg";
      width: number;
      height: number;
      sizeBytes: number;
    }
  | {
      ok: false;
      code: string;
      message?: string;
    };

declare global {
  interface Window {
    __echotooDevHeicNormalize?: (
      file: File,
    ) => Promise<EchoPhotoNormalizeDiagnosticReport>;
  }
}

export function registerEchoPhotoNormalizeDiagnostic(): void {
  if (!Capacitor.isNativePlatform()) return;
  window.__echotooDevHeicNormalize = (file) =>
    runEchoPhotoNormalizeDiagnostic(file).then((report) => {
      if (report.ok) {
        console.info(LOG, {
          mimeType: report.mimeType,
          width: report.width,
          height: report.height,
          sizeBytes: report.sizeBytes,
        });
      } else {
        console.info(LOG, { code: report.code });
      }
      return report;
    });
}

export async function runEchoPhotoNormalizeDiagnostic(
  file: File,
  options?: { maxEdgePx?: number; jpegQuality?: number },
): Promise<EchoPhotoNormalizeDiagnosticReport> {
  if (!Capacitor.isNativePlatform()) {
    return { ok: false, code: "not_native" };
  }
  if (!file || file.size <= 0) {
    return { ok: false, code: "invalid_options" };
  }

  const sourceName = `${SOURCE_DIR}/source-${Date.now()}.heic`;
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
      maxEdgePx: options?.maxEdgePx ?? 1200,
      jpegQuality: options?.jpegQuality ?? 92,
    });
    outputUri = result.uri;
    const jpeg = await Filesystem.readFile({ path: result.uri });
    const encoded = typeof jpeg.data === "string" ? jpeg.data : "";
    if (!encoded.startsWith("/9j/") || result.mimeType !== "image/jpeg") {
      return { ok: false, code: "decode_failed" };
    }
    if (result.width < 1 || result.height < 1 || result.sizeBytes < 1) {
      return { ok: false, code: "decode_failed" };
    }
    const longEdge = Math.max(result.width, result.height);
    if (longEdge > (options?.maxEdgePx ?? 1200)) {
      return { ok: false, code: "decode_failed" };
    }
    return {
      ok: true,
      mimeType: "image/jpeg",
      width: result.width,
      height: result.height,
      sizeBytes: result.sizeBytes,
    };
  } catch (error) {
    const coded = error as { code?: string; message?: string };
    return {
      ok: false,
      code: coded.code || "decode_failed",
    };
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
