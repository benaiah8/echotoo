/**
 * After a newly created contextual comment, join the sender's Duo pool
 * for that source post. Does not express interest or complete a match.
 * A same-id retry (created: false) must not join again.
 *
 * `profile_photo_required` is a policy skip (not a sticky pool failure).
 */
import { isPeopleConnectProfilePhotoRequiredError } from "./peopleConnectHardening";

export type JoinDuoPoolAfterCreatedCommentResult =
  | "skipped"
  | "joined"
  | "failed"
  | "photo_required";

export async function joinDuoPoolAfterCreatedComment(input: {
  created: boolean;
  sourcePostId: string;
  join: (sourcePostId: string) => Promise<unknown>;
}): Promise<JoinDuoPoolAfterCreatedCommentResult> {
  if (!input.created) return "skipped";
  const sourcePostId = input.sourcePostId.trim();
  if (!sourcePostId) return "failed";
  try {
    await input.join(sourcePostId);
    return "joined";
  } catch (err) {
    if (isPeopleConnectProfilePhotoRequiredError(err)) return "photo_required";
    return "failed";
  }
}
