/**
 * M7.3B — Device-local message bubble text size preference.
 * Viewer-only; does not sync to Supabase or change message content.
 */

export type DmMessageTextSize = "small" | "medium" | "large";

export const DM_MESSAGE_TEXT_SIZE_STORAGE_KEY = "dm-message-text-size";
export const DM_BUBBLE_FONT_SIZE_CSS_VAR = "--dm-bubble-font-size";

export const DM_MESSAGE_TEXT_SIZE_PX: Record<DmMessageTextSize, string> = {
  small: "13px",
  medium: "14px",
  large: "17px",
};

export const DM_MESSAGE_TEXT_SIZE_DEFAULT: DmMessageTextSize = "medium";

export const DM_MESSAGE_TEXT_SIZE_OPTIONS: readonly DmMessageTextSize[] = [
  "small",
  "medium",
  "large",
] as const;

export const DM_MESSAGE_TEXT_SIZE_LABELS: Record<DmMessageTextSize, string> = {
  small: "Small",
  medium: "Medium",
  large: "Large",
};

/**
 * M7.3C — Text size is a viewer preference; show on the same long-press
 * kinds as Reply (text / image / shared_post). Not admin- or ownership-gated.
 */
export function canShowMessageTextSizeAction(
  kind: string | null | undefined
): boolean {
  return kind === "text" || kind === "image" || kind === "shared_post";
}

export function parseDmMessageTextSize(
  raw: string | null | undefined
): DmMessageTextSize {
  if (raw === "small" || raw === "medium" || raw === "large") return raw;
  return DM_MESSAGE_TEXT_SIZE_DEFAULT;
}

/** Safe read; invalid / missing / storage errors → medium. */
export function getInitialDmMessageTextSize(): DmMessageTextSize {
  try {
    return parseDmMessageTextSize(
      localStorage.getItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY)
    );
  } catch {
    return DM_MESSAGE_TEXT_SIZE_DEFAULT;
  }
}

/**
 * Apply size to document root CSS var and persist when storage allows.
 * Idempotent for the same preference value.
 */
export function applyDmMessageTextSize(size: DmMessageTextSize): void {
  const next = parseDmMessageTextSize(size);
  const px = DM_MESSAGE_TEXT_SIZE_PX[next];
  try {
    if (typeof document !== "undefined") {
      document.documentElement.style.setProperty(
        DM_BUBBLE_FONT_SIZE_CSS_VAR,
        px
      );
    }
  } catch {
    /* ignore DOM access failures */
  }
  try {
    localStorage.setItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY, next);
  } catch {
    /* private browsing / restricted storage */
  }
}

/** Boot helper: read storage (or default) and apply to the root. */
export function initDmMessageTextSize(): DmMessageTextSize {
  const size = getInitialDmMessageTextSize();
  applyDmMessageTextSize(size);
  return size;
}
