/**
 * Phase A / A.1 — list-host visibility → register hostId + revoke on leave.
 * Stable hostId is required; visibility flips do not require Post rerenders.
 *
 * Visible: register (refcount). Hidden/unmount: unregister (last ref → releaseAll).
 */

import { useLayoutEffect } from "react";
import {
  registerPublishedListVideoHost,
  releaseAllPublishedListVideoOwnership,
  type PublishedListVideoHostId,
} from "./publishedListVideoCoordinator";

/** Pure transition predicate (unit-tested). */
export function shouldReleasePublishedListVideoOnHostHide(
  wasHostVisible: boolean,
  isHostVisible: boolean,
): boolean {
  return wasHostVisible === true && isHostVisible === false;
}

/**
 * @deprecated Phase A.1 prefers register/unregister; kept for unit tests of the
 * true→false predicate side effect.
 */
export function applyPublishedListVideoHostHideTransition(
  wasHostVisible: boolean,
  isHostVisible: boolean,
  releaseAll: () => void = releaseAllPublishedListVideoOwnership,
): boolean {
  if (!shouldReleasePublishedListVideoOnHostHide(wasHostVisible, isHostVisible)) {
    return false;
  }
  releaseAll();
  return true;
}

/**
 * Layout-phase host lifecycle:
 * - mount/visible → register hostId
 * - hide/unmount → unregister (refcount; last ref releases ACTIVE/WARM)
 * Mount-as-hidden does not register (cannot steal another host).
 */
export function useReleasePublishedListVideoOnHostHide(
  hostId: PublishedListVideoHostId,
  hostVisible: boolean,
): void {
  useLayoutEffect(() => {
    if (!hostVisible) return;
    const id = typeof hostId === "string" ? hostId.trim() : "";
    if (!id) return;
    return registerPublishedListVideoHost(id);
  }, [hostId, hostVisible]);
}
