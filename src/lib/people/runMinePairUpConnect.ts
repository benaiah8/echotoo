/**
 * Single Mine/Discover Pair Up Connect orchestration.
 * Dock Connect and Profile-from-Mine Connect both call this — one mutation path.
 *
 * Mine (my_plans): express_pair_up_interest
 * Discover: connect_discover_pair_up
 * Organic Profile rail stays on its own connect_profile path (not used here).
 */
import toast from "react-hot-toast";
import { getProfileByUserId } from "../../api/services/follows";
import { connectDiscoverPairUp } from "../../api/services/pairUp";
import type { PairUpCandidate, PairUpExpressResult } from "./types";
import {
  isPeopleConnectStaleEligibilityError,
  logPeopleConnectFailureDev,
  peopleConnectUserToastKind,
  type PeopleConnectRpcName,
} from "./peopleConnectHardening";
import {
  beginDiscoverHeartPending,
  cancelDiscoverHeartPending,
  clearDiscoverHeartOpportunity,
  confirmDiscoverHeart,
} from "./discoverHeartState";
import {
  openRequiredPhotoParticipationPrompt,
  resolveRequiredPhotoParticipation,
} from "../peoplePhotoPromptPolicy";
import { REQUIRED_PHOTO_ELIGIBILITY_UNKNOWN_TOAST } from "../pairUpPhotoPromptCopy";
import { getCachedViewerProfileForPhotoPrompt } from "../resolveViewerProfileForPhotoPrompt";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

export type MinePairUpConnectScope = "my_plans" | "discover";

export type MinePairUpConnectExpress = (
  toOpportunityId: string
) => Promise<PairUpExpressResult>;

export type MinePairUpConnectHost = {
  /** Guard: already in flight / locked / photo prompt open. */
  shouldAbortBeforeStart: () => boolean;
  isDevMock: (target: PairUpCandidate) => boolean;
  ensureAuthed: () => boolean;
  authUserId: string | null;
  express: MinePairUpConnectExpress;
  applyUnmatchedRemoval: (leavingId: string) => void;
  /**
   * Matched: remove opp, advance neighbor, suspend session; then host runs
   * completePairUpMatch + DM navigate.
   */
  applyMatchedAndComplete: (leavingId: string) => Promise<void>;
  setPinned: (target: PairUpCandidate | null) => void;
  setPhaseExpressing: () => void;
  setPhaseIdle: () => void;
  beginFlight: () => void;
  endFlight: () => void;
  /** Discover unmatched Heart: keep the card and mark this opportunity active. */
  onDiscoverHeartExpressed?: (opportunityId: string, expressed: boolean) => void;
  /** Duo unmatched Connect succeeded. Not called for a match or a failure. */
  onDuoUnmatchedConfirmed?: (opportunityId: string) => void;
};

export type MinePairUpConnectRequest = {
  target: PairUpCandidate;
  scope: MinePairUpConnectScope;
  host: MinePairUpConnectHost;
  /**
   * Discover Heart button. The runner marks this opportunity pending and
   * does not take the deck-wide Connect lock.
   */
  heartAlreadyPending?: boolean;
};

export type MinePairUpConnectStatus =
  | "matched"
  | "open"
  | "failed"
  | "aborted"
  | "ignored";

function openRequiredPhotoRecovery(
  userId: string,
  intentKey: string,
  onDismiss?: () => void,
): boolean {
  const profile = getCachedViewerProfileForPhotoPrompt(userId);
  if (!profile) {
    void getProfileByUserId(userId).catch(() => {});
    return false;
  }
  return openRequiredPhotoParticipationPrompt({
    intentKey,
    profile,
    recovery: true,
    onDismiss,
  });
}

/**
 * Starts Connect for a captured target. Required photo gate may defer the
 * mutation; flight stays held until dismiss releases. Upload never auto-runs
 * the mutation — user must tap Connect / Heart again.
 */
export async function runMinePairUpConnect(
  request: MinePairUpConnectRequest
): Promise<MinePairUpConnectStatus> {
  const { target, scope, host } = request;
  const trackHeart = scope === "discover" && request.heartAlreadyPending === true;
  if (scope !== "my_plans" && scope !== "discover") return "ignored";
  if (host.shouldAbortBeforeStart()) return "ignored";

  if (host.isDevMock(target)) {
    host.applyUnmatchedRemoval(target.opportunity_id);
    return "open";
  }

  if (!host.ensureAuthed()) return "aborted";
  const userId = host.authUserId;
  if (!userId) return "aborted";

  if (trackHeart) {
    const started = beginDiscoverHeartPending(
      userId,
      target.opportunity_id,
      target.expressed_by_me
    );
    if (!started) return "ignored";
  }

  const releaseFlight = () => {
    if (trackHeart) {
      cancelDiscoverHeartPending(userId, target.opportunity_id);
      return;
    }
    host.endFlight();
  };

  const intentKey = `connect:${target.opportunity_id}:${scope}`;

  const runMutation = async (): Promise<MinePairUpConnectStatus> => {
    const rpc: PeopleConnectRpcName =
      scope === "discover"
        ? "connect_discover_pair_up"
        : "express_pair_up_interest";
    host.setPinned(target);
    if (trackHeart) {
      /* Pending is already scoped to this opportunity. */
    } else {
      host.setPhaseExpressing();
    }
    try {
      const result =
        scope === "discover"
          ? await connectDiscoverPairUp(target.opportunity_id)
          : await host.express(target.opportunity_id);
      if (result.matched) {
        if (scope === "discover") {
          clearDiscoverHeartOpportunity(target.opportunity_id);
        }
        await host.applyMatchedAndComplete(target.opportunity_id);
        return "matched";
      }
      host.setPinned(null);
      if (!trackHeart) host.setPhaseIdle();
      if (scope === "discover") {
        confirmDiscoverHeart(userId, target.opportunity_id, true);
        host.onDiscoverHeartExpressed?.(target.opportunity_id, true);
        toast.success(peopleUiCopy.discoverAddedToP2p);
      } else {
        host.onDuoUnmatchedConfirmed?.(target.opportunity_id);
      }
      return "open";
    } catch (err) {
      host.setPinned(null);
      if (!trackHeart) host.setPhaseIdle();
      if (trackHeart) {
        cancelDiscoverHeartPending(userId, target.opportunity_id);
      }
      logPeopleConnectFailureDev({
        rpc,
        err,
        opportunityId: target.opportunity_id,
        sourcePostId: target.source_post_id,
        scope,
      });
      const toastKind = peopleConnectUserToastKind(err);
      if (toastKind === "photo_required") {
        openRequiredPhotoRecovery(userId, intentKey);
        return "failed";
      }
      toast.error(
        toastKind === "stale"
          ? peopleUiCopy.deckConnectUnavailable
          : peopleUiCopy.deckExpressError
      );
      if (isPeopleConnectStaleEligibilityError(err)) {
        if (scope === "discover") {
          clearDiscoverHeartOpportunity(target.opportunity_id);
        }
        host.applyUnmatchedRemoval(target.opportunity_id);
      }
      return "failed";
    } finally {
      releaseFlight();
    }
  };

  if (!trackHeart) host.beginFlight();

  const decision = resolveRequiredPhotoParticipation(userId);
  if (decision.status === "allow") {
    return runMutation();
  }

  if (decision.status === "unknown") {
    void getProfileByUserId(userId).catch(() => {});
    toast.error(REQUIRED_PHOTO_ELIGIBILITY_UNKNOWN_TOAST);
    releaseFlight();
    return "aborted";
  }

  const opened = openRequiredPhotoParticipationPrompt({
    intentKey,
    profile: decision.profile,
    onDismiss: () => {
      releaseFlight();
    },
  });
  if (!opened) {
    /* Another connect/join intent already owns the singleton prompt. */
    releaseFlight();
    return "aborted";
  }
  return "ignored";
}
