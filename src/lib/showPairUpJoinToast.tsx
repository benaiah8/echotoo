/**
 * Event Duo join-success toast: confirmation panel + Add note + Explore Duo + remove.
 * Shared by Feed, Post Detail, and People controls.
 */

import { PiNotePencil, PiTrash } from "react-icons/pi";
import { leavePairUp } from "../api/services/pairUp";
import { openPairUpNote } from "./pairUpActiveOverlayStore";
import { setOptimisticPairUpJoinState } from "./pairUpJoinStore";
import { requestPeopleDuoOpen } from "./peopleDuoOpenIntentStore";
import { requestPeopleTabSuccessPulse } from "./peopleTabSuccessPulseStore";
import { retainedNavigate } from "./retainedTabRoute";
import {
  dismissSocialActionToast,
  showSocialActionToast,
} from "./showSocialActionToast";
import { peopleUiCopy } from "../pages/people/peopleUiCopy";
import { Paths } from "../router/Paths";
import toast from "react-hot-toast";

export function pairUpJoinToastId(postId: string): string {
  return `pair-up-join:${postId}`;
}

export function dismissPairUpJoinToast(postId: string): void {
  if (!postId) return;
  dismissSocialActionToast(pairUpJoinToastId(postId));
}

export function showPairUpJoinToast(
  postId: string,
  options?: { onLeft?: () => void }
): void {
  if (!postId) return;
  const id = pairUpJoinToastId(postId);

  // Confirmed Duo interest only — toast is never shown on join failure.
  requestPeopleTabSuccessPulse("duo");

  showSocialActionToast({
    id,
    variant: "duo",
    title: peopleUiCopy.joinToastTitle,
    titleCompact: peopleUiCopy.joinToastTitleCompact,
    primaryAction: {
      label: peopleUiCopy.joinToastExplore,
      onClick: () => {
        requestPeopleDuoOpen();
        retainedNavigate(Paths.people);
      },
    },
    secondaryAction: {
      label: peopleUiCopy.joinToastAddNote,
      icon: <PiNotePencil size={18} aria-hidden />,
      onClick: () => {
        openPairUpNote(postId);
      },
    },
    dismissAction: {
      ariaLabel: peopleUiCopy.joinToastUndoAria,
      icon: <PiTrash size={18} aria-hidden />,
      onClick: () => {
        void (async () => {
          const revert = setOptimisticPairUpJoinState(postId, false);
          try {
            await leavePairUp(postId);
            options?.onLeft?.();
          } catch {
            revert?.();
            toast.error(peopleUiCopy.undoError);
          }
        })();
      },
    },
    disclosure: {
      label: peopleUiCopy.joinToastHowLabel,
      body: peopleUiCopy.joinToastHowBody,
      closeAriaLabel: peopleUiCopy.joinToastHowCloseAria,
    },
  });
}
