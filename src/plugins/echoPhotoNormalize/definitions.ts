export type EchoPhotoNormalizeOptions = {
  /** file:// URI or absolute path inside app cache, files, or temporary storage. */
  sourcePath: string;
  /** Longest edge of the intermediate JPEG, in pixels. */
  maxEdgePx: number;
  /** JPEG quality from 1 to 100. This is not the final upload quality. */
  jpegQuality: number;
};

export type EchoPhotoNormalizeResult = {
  uri: string;
  path: string;
  mimeType: "image/jpeg";
  width: number;
  height: number;
  sizeBytes: number;
};

export interface EchoPhotoNormalizePlugin {
  normalize(options: EchoPhotoNormalizeOptions): Promise<EchoPhotoNormalizeResult>;
}
