/**
 * Canonical counts are the post row aggregates.
 * Effective counts add the experience demo adjustment when that adjustment
 * was actually returned. A missing effective count is unknown. It is not zero,
 * and for an experience it is not the canonical count.
 */

export type EngagementCountSource = {
  type?: string | null;
  like_count?: number | null;
  effective_like_count?: number | null;
  save_count?: number | null;
  effective_save_count?: number | null;
  rating_average?: number | null;
  effective_rating_average?: number | null;
  rating_count?: number | null;
  effective_rating_count?: number | null;
};

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function projectPair(
  type: string | null | undefined,
  canonical: unknown,
  effective: unknown,
): { canonical?: number; effective?: number } {
  const real = finiteNumber(canonical);
  const shown = finiteNumber(effective);
  if (shown != null) {
    return {
      canonical: real == null ? undefined : Math.max(0, real),
      effective: Math.max(0, shown),
    };
  }
  if (type !== "experience" && real != null) {
    const value = Math.max(0, real);
    return { canonical: value, effective: value };
  }
  return { canonical: real == null ? undefined : Math.max(0, real) };
}

export function projectEngagementCounts<T extends EngagementCountSource>(
  post: T,
): T & EngagementCountSource {
  const likes = projectPair(post.type, post.like_count, post.effective_like_count);
  const saves = projectPair(post.type, post.save_count, post.effective_save_count);
  const ratingAverage = projectPair(
    post.type,
    post.rating_average,
    post.effective_rating_average,
  );
  const ratingCount = projectPair(
    post.type,
    post.rating_count,
    post.effective_rating_count,
  );
  return {
    ...post,
    like_count: likes.canonical,
    effective_like_count: likes.effective,
    save_count: saves.canonical,
    effective_save_count: saves.effective,
    rating_average: ratingAverage.canonical ?? null,
    effective_rating_average: ratingAverage.effective ?? null,
    rating_count: ratingCount.canonical ?? null,
    effective_rating_count: ratingCount.effective ?? null,
  };
}

export function engagementFields(post: EngagementCountSource): {
  like_count?: number;
  effective_like_count?: number;
  save_count?: number;
  effective_save_count?: number;
  rating_average: number | null;
  effective_rating_average: number | null;
  rating_count: number | null;
  effective_rating_count: number | null;
} {
  const projected = projectEngagementCounts(post);
  const count = (value: number | null | undefined) =>
    typeof value === "number" ? value : undefined;
  return {
    like_count: count(projected.like_count),
    effective_like_count: count(projected.effective_like_count),
    save_count: count(projected.save_count),
    effective_save_count: count(projected.effective_save_count),
    rating_average: projected.rating_average ?? null,
    effective_rating_average: projected.effective_rating_average ?? null,
    rating_count: projected.rating_count ?? null,
    effective_rating_count: projected.effective_rating_count ?? null,
  };
}

export function displayedLikeCount(
  post: EngagementCountSource | null | undefined,
): number | null {
  if (!post) return null;
  const projected = projectEngagementCounts(post);
  return typeof projected.effective_like_count === "number"
    ? projected.effective_like_count
    : null;
}

export function displayedRatingAverage(
  post: EngagementCountSource | null | undefined,
): number | null {
  if (!post) return null;
  const projected = projectEngagementCounts(post);
  return typeof projected.effective_rating_average === "number"
    ? projected.effective_rating_average
    : null;
}

export function displayedRatingCount(
  post: EngagementCountSource | null | undefined,
): number | null {
  if (!post) return null;
  const projected = projectEngagementCounts(post);
  return typeof projected.effective_rating_count === "number"
    ? projected.effective_rating_count
    : null;
}
