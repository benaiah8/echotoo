/**
 * Narrow lifecycle hook: claim obscuring while `open` is true.
 * Call only from overlay roots (Share / Rating), not action buttons.
 */

import { useEffect } from "react";
import {
  claimPublishedVideoObscuringOverlay,
  releasePublishedVideoObscuringOverlay,
} from "./publishedVideoObscuringOverlay";

export function usePublishedVideoObscuringOverlay(
  open: boolean,
  source: string,
): void {
  useEffect(() => {
    if (!open) return;
    const claimId = claimPublishedVideoObscuringOverlay(source);
    return () => {
      releasePublishedVideoObscuringOverlay(claimId);
    };
  }, [open, source]);
}
