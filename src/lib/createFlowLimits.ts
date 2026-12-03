/**
 * Create-flow limits: post-level (caption / hashtags) + per-activity wizard fields.
 * Keep activity limits in sync with {@link createFlowLimitUtils}.
 */
export const CREATE_FLOW_CAPTION_MAX = 800;

/**
 * Product max for newly created posts (Interest Discovery Phase 4B).
 * New publishes must have at most this many tags after normalize+dedupe.
 */
export const CREATE_POST_TAG_MAX = 4;

/**
 * Absolute normalize/dedupe ceiling for legacy drafts that may still hold
 * more than {@link CREATE_POST_TAG_MAX} (previous UI max was 12).
 * Used only as a safety bound — never as a silent product truncate on edit.
 */
export const CREATE_FLOW_HASHTAG_STORAGE_CEILING = 12;

/**
 * UI “can I add another tag?” limit — same as {@link CREATE_POST_TAG_MAX}.
 * Legacy lists already above this remain loadable; adds are blocked.
 */
export const CREATE_FLOW_HASHTAG_MAX = CREATE_POST_TAG_MAX;

export const CREATE_FLOW_HASHTAG_TOKEN_MAX = 24;

/** V4 Finalize "Key details" (stored as additional_info title V4KeyInfo). */
export const V4_KEY_INFO_MAX_ITEMS = 4;
export const V4_KEY_INFO_VALUE_MAX = 56;

/** Per-step activity builder (stops, images, location, etc.) — used across create sections. */
export const CREATE_FLOW_LIMITS = {
  activities: {
    maxStopsPerPost: 10,
    customActivityMaxChars: 80,
    maxActivityTagLinesPerStop: 6,
    activityPrimaryLineMaxChars: 40,
    /** Second+ lines in the per-stop activity notes list (composer only). */
    activityNoteLineMaxChars: 180,
    placeNameMaxChars: 120,
    googleMapsLinkMaxChars: 2048,
    locationExtraDetailsMaxChars: 500,
    maxAdditionalDetailItemsPerStop: 8,
    additionalDetailCustomTitleMaxChars: 40,
    additionalDetailValueMaxChars: 200,
    /** Max images for the whole post (all stops combined). No separate per-stop cap. */
    maxTotalImagesPerPost: 10,
  },
} as const;

/**
 * Truncates to max length only — preserves line breaks and does not strip newline characters.
 */
export function clampCaption(value: string): string {
  if (value.length <= CREATE_FLOW_CAPTION_MAX) return value;
  return value.slice(0, CREATE_FLOW_CAPTION_MAX);
}

/**
 * Normalize a single post-level hashtag token: trim, lowercase, strip leading `#`
 * (including repeated `#` so legacy `##fun` matches `fun`), then cap length.
 * Matches Interest Discovery `normalize_interest_tag_token` / client prefs helpers.
 */
export function normalizeHashtagToken(raw: string): string {
  let t = raw.trim().toLowerCase();
  while (t.startsWith("#")) {
    t = t.slice(1);
  }
  if (!t) return "";
  return t.length > CREATE_FLOW_HASHTAG_TOKEN_MAX
    ? t.slice(0, CREATE_FLOW_HASHTAG_TOKEN_MAX)
    : t;
}

/**
 * Post-level hashtag display: always exactly one leading `#` for non-empty stored values.
 * Safe for legacy rows that still include one or more leading `#`.
 */
export function formatHashtagForDisplay(raw: string): string {
  const core = normalizeHashtagToken(raw);
  if (!core) return "";
  return `#${core}`;
}

/**
 * Normalize + dedupe post tags without applying the product max of 4.
 * Stops only at {@link CREATE_FLOW_HASHTAG_STORAGE_CEILING} (legacy UI ceiling).
 * Does not silently drop grandfathered tags in the 5–12 range.
 */
export function sanitizeTagsForPublish(tags: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    if (out.length >= CREATE_FLOW_HASHTAG_STORAGE_CEILING) break;
    const v = normalizeHashtagToken(raw);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

/** True when another tag may be added (count already at/above product max → false). */
export function canAcceptAnotherCreatePostTag(tagCount: number): boolean {
  return tagCount < CREATE_POST_TAG_MAX;
}

export function isCreatePostTagsOverProductLimit(tagCount: number): boolean {
  return tagCount > CREATE_POST_TAG_MAX;
}

export function createPostTagsOverLimitMessage(opts: {
  count: number;
  isEditMode?: boolean;
}): string | null {
  if (!isCreatePostTagsOverProductLimit(opts.count)) return null;
  if (opts.isEditMode) {
    return `This post has ${opts.count} tags (max ${CREATE_POST_TAG_MAX} for new posts). You can remove tags, but you cannot add new ones until you have ${CREATE_POST_TAG_MAX} or fewer.`;
  }
  return `Posts can have at most ${CREATE_POST_TAG_MAX} tags. Remove ${opts.count - CREATE_POST_TAG_MAX} before publishing.`;
}

export class CreatePostTagLimitError extends Error {
  readonly code = "CREATE_POST_TAG_LIMIT" as const;

  constructor(message: string) {
    super(message);
    this.name = "CreatePostTagLimitError";
  }
}

export function isCreatePostTagLimitError(
  err: unknown
): err is CreatePostTagLimitError {
  return (
    err instanceof CreatePostTagLimitError ||
    (!!err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: unknown }).code === "CREATE_POST_TAG_LIMIT")
  );
}

export type AssertCreatePostTagsForPublishArgs = {
  tags: string[];
  isEditMode: boolean;
  /**
   * Normalized tags from the published post / edit bootstrap at session start.
   * Required for edit grandfathering when the working list is still over the
   * product max. Ignored for create.
   */
  baselineTags?: string[] | null;
};

/**
 * Validate tags for create/republish. Normalizes first; never silently truncates
 * to the product max.
 *
 * - Create: at most {@link CREATE_POST_TAG_MAX} tags.
 * - Edit ≤ max: any compliant set.
 * - Edit > max: only removals from baseline (subset); no new tokens; count must
 *   not increase. Unchanged legacy sets pass.
 */
export function assertCreatePostTagsForPublish(
  args: AssertCreatePostTagsForPublishArgs
): string[] {
  const normalized = sanitizeTagsForPublish(args.tags);

  if (!args.isEditMode) {
    if (normalized.length > CREATE_POST_TAG_MAX) {
      throw new CreatePostTagLimitError(
        createPostTagsOverLimitMessage({
          count: normalized.length,
          isEditMode: false,
        }) ?? `Posts can have at most ${CREATE_POST_TAG_MAX} tags.`
      );
    }
    return normalized;
  }

  if (normalized.length <= CREATE_POST_TAG_MAX) {
    return normalized;
  }

  const baseline = sanitizeTagsForPublish(args.baselineTags ?? []);
  if (baseline.length === 0) {
    // No baseline → cannot grandfather an over-limit set on edit.
    throw new CreatePostTagLimitError(
      createPostTagsOverLimitMessage({
        count: normalized.length,
        isEditMode: true,
      }) ?? `At most ${CREATE_POST_TAG_MAX} tags allowed.`
    );
  }

  if (normalized.length > baseline.length) {
    throw new CreatePostTagLimitError(
      `Cannot add tags while this post has more than ${CREATE_POST_TAG_MAX}. Remove tags first.`
    );
  }

  const baselineSet = new Set(baseline);
  for (const t of normalized) {
    if (!baselineSet.has(t)) {
      throw new CreatePostTagLimitError(
        `Cannot add new tags while this post has more than ${CREATE_POST_TAG_MAX}. Remove tags first.`
      );
    }
  }

  return normalized;
}
