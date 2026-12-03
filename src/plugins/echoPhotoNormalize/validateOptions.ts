export const ECHO_PHOTO_NORMALIZE_ERROR = {
  invalid_options: "invalid_options",
  invalid_type: "invalid_type",
  unsupported: "unsupported",
  decode_failed: "decode_failed",
  io_failed: "io_failed",
  not_implemented: "not_implemented",
} as const;

export function validateEchoPhotoNormalizeOptions(
  options: {
    sourcePath?: string;
    maxEdgePx?: number;
    jpegQuality?: number;
  } | null
  | undefined,
): string | null {
  if (!options?.sourcePath?.trim()) return "sourcePath is required";
  if (!Number.isInteger(options.maxEdgePx) || (options.maxEdgePx ?? 0) < 1 || (options.maxEdgePx ?? 0) > 4096) {
    return "maxEdgePx is out of range";
  }
  if (!Number.isInteger(options.jpegQuality) || (options.jpegQuality ?? 0) < 1 || (options.jpegQuality ?? 0) > 100) {
    return "jpegQuality is out of range";
  }
  return null;
}
