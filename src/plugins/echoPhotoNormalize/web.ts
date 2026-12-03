import { WebPlugin } from "@capacitor/core";
import type {
  EchoPhotoNormalizeOptions,
  EchoPhotoNormalizePlugin,
  EchoPhotoNormalizeResult,
} from "./definitions";
import { ECHO_PHOTO_NORMALIZE_ERROR } from "./errors";
import { validateEchoPhotoNormalizeOptions } from "./validateOptions";

export class EchoPhotoNormalizeWeb extends WebPlugin implements EchoPhotoNormalizePlugin {
  async normalize(options: EchoPhotoNormalizeOptions): Promise<EchoPhotoNormalizeResult> {
    const invalid = validateEchoPhotoNormalizeOptions(options);
    if (invalid) {
      throw errorWithCode(ECHO_PHOTO_NORMALIZE_ERROR.invalid_options, invalid);
    }
    throw errorWithCode(
      ECHO_PHOTO_NORMALIZE_ERROR.not_implemented,
      "EchoPhotoNormalize is only available in the Android and iOS app",
    );
  }
}

function errorWithCode(code: string, message: string): Error {
  const error = new Error(message) as Error & { code?: string };
  error.code = code;
  return error;
}
