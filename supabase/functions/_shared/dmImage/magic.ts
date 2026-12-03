/** JPEG / WebP signatures. GIF, PNG, HEIC, and MIME labels are not accepted. */

export const DM_IMAGE_MAGIC_PREFIX_BYTES = 16;

export type DmImageContentType = "image/jpeg" | "image/webp";

export function detectDmImageMagic(
  bytes: Uint8Array
): DmImageContentType | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function encodeMagicPrefix(bytes: Uint8Array): string {
  const slice = bytes.subarray(0, DM_IMAGE_MAGIC_PREFIX_BYTES);
  let binary = "";
  for (let i = 0; i < slice.length; i += 1) {
    binary += String.fromCharCode(slice[i]!);
  }
  return btoa(binary);
}
