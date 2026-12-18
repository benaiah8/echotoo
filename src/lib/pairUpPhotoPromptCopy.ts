/** Single-sentence contextual copy for ProfilePhotoPromptOverlay (reminder). */
export const PAIR_UP_PHOTO_PROMPT_TITLE =
  "Add a photo so people know who they're pairing up with.";

/** @deprecated Render title only; kept for API compatibility. */
export const PAIR_UP_PHOTO_PROMPT_DESCRIPTION = "";

/** People deck Send P2P / Connect copy variant. */
export const PAIR_UP_CONNECT_PHOTO_PROMPT_TITLE =
  "Add a photo so people know who they're connecting with.";

export const PAIR_UP_CONNECT_PHOTO_PROMPT_DESCRIPTION = "";

/** Group Up browse Join / Request copy variant. */
export const GROUP_UP_JOIN_PHOTO_PROMPT_TITLE =
  "Add a photo so people know who they're making plans with.";

export const GROUP_UP_JOIN_PHOTO_PROMPT_DESCRIPTION = "";

/** Group Up create / host copy variant. */
export const GROUP_UP_CREATE_PHOTO_PROMPT_TITLE =
  "Add a photo so people know who they're making plans with.";

export const GROUP_UP_CREATE_PHOTO_PROMPT_DESCRIPTION = "";

/**
 * Discover browse-required overlay — single sentence.
 * Accent only the trailing call to action (see PeoplePhotoBrowseRequired).
 */
export const DISCOVER_PHOTO_BROWSE_REQUIRED_PREFIX =
  "To keep discovering more people, ";

export const DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT = "add a profile photo";

export const DISCOVER_PHOTO_BROWSE_REQUIRED_MESSAGE =
  `${DISCOVER_PHOTO_BROWSE_REQUIRED_PREFIX}${DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT}.`;

/**
 * Required-mode participation prompt defaults (Duo / Group / Open Plan).
 * Discover browse uses DISCOVER_PHOTO_BROWSE_* above — keep these separate.
 */
export const REQUIRED_PHOTO_PROMPT_TITLE = "Find people to make plans with";

export const REQUIRED_PHOTO_PROMPT_DESCRIPTION =
  "Add a profile photo to keep discovering people to meet up with, explore places, and enjoy events together.";

export const REQUIRED_PHOTO_PROMPT_PRIMARY_LABEL = "Add Photo";

/**
 * Backend `profile_photo_required` recovery — distinct from normal Discover /
 * participation required copy.
 */
export const PHOTO_REJECTION_RECOVERY_PROMPT_TITLE = "Update your profile photo";

export const PHOTO_REJECTION_RECOVERY_PROMPT_DESCRIPTION =
  "We couldn't verify your current photo. Add or replace a photo to continue connecting with people.";

export const PHOTO_REJECTION_RECOVERY_PROMPT_PRIMARY_LABEL = "Update Photo";

/** Cache-miss eligibility — do not authorize; warm + retry. */
export const REQUIRED_PHOTO_ELIGIBILITY_UNKNOWN_TOAST =
  "Couldn't verify your profile photo. Try again.";
