// PERF: compress originals client-side before upload
import { encodePreferredWebpOrJpeg } from "./imageEncodeIntegrity";
import { isHeicOrHeifImageFile } from "./postImagePipeline";

/**
 * HEIC/HEIF: resized decode only. A failed resize must not decode the original.
 * Other types keep the existing full-decode path.
 */
export async function fileToBitmap(file: File, resizeWidth?: number) {
  if (isHeicOrHeifImageFile(file)) {
    if (typeof createImageBitmap !== "function" || !resizeWidth) {
      throw new Error("Could not process HEIC image");
    }
    try {
      return await createImageBitmap(file, {
        resizeWidth,
        resizeQuality: "high",
      });
    } catch {
      throw new Error("Could not process HEIC image");
    }
  }

  // Safari fallback: createImageBitmap may fail; fallback via <img>
  try {
    return await createImageBitmap(file);
  } catch {
    return await new Promise<ImageBitmap>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((b) => {
          if (!b) return reject(new Error("toBlob failed"));
          createImageBitmap(b).then(resolve, reject);
        });
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
}

async function bitmapToBlob(bitmap: ImageBitmap, maxW: number, quality = 0.8) {
  const ratio = bitmap.height / bitmap.width;
  const w = Math.min(bitmap.width, maxW);
  const h = Math.round(w * ratio);

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const encoded = await encodePreferredWebpOrJpeg({
    webpQuality: quality,
    jpegQuality: quality,
    jpegExtension: "jpg",
    encode: (mime, encodeQuality) =>
      canvas.convertToBlob({ type: mime, quality: encodeQuality }),
  });
  return encoded.blob;
}

export async function compressImage(file: File, maxW = 2000, quality = 0.85) {
  const bmp = isHeicOrHeifImageFile(file)
    ? await fileToBitmap(file, maxW)
    : await fileToBitmap(file);
  return await bitmapToBlob(bmp, maxW, quality);
}
