import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { PiCopy, PiX } from "react-icons/pi";
import { useOverlayBackgroundScrollLock } from "../../hooks/useOverlayBackgroundScrollLock";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import { closeInviteFriendsSheet } from "../../lib/inviteFriendsSheet";
import { decideFiltersHandleDrag } from "../../lib/homeFiltersHandleDrag";
import { copyInviteLink, shareInviteTarget } from "../../lib/inviteShare";
import { PUBLIC_LINKS } from "../../lib/publicLinks";
import { acquirePullToRefreshBlock } from "../../lib/pullToRefreshBlock";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import {
  DISMISS_EXIT_MS,
  homeFiltersDismissBackdropClass,
  homeFiltersSheetSurfaceClass,
} from "../home/HomeFiltersOverlay";

function sheetHost(): HTMLElement {
  return document.querySelector(".desktop-phone-frame") ?? document.body;
}

const actionClass = [
  "flex h-11 w-full items-center justify-center rounded-full px-3",
  "border border-[var(--bottom-tab-border)] bg-[var(--glass-bg)]",
  "text-[13px] font-semibold text-[var(--text)]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]",
].join(" ");

export function InviteFriendsSheet() {
  const open = true;
  const titleId = useId();
  const [translateY, setTranslateY] = useState(0);
  const [dragTransition, setDragTransition] = useState(false);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);

  usePublishedVideoObscuringOverlay(open, "invite-friends-sheet");
  useOverlayBackgroundScrollLock(open);

  useEffect(() => {
    setHost(sheetHost());
    return acquirePullToRefreshBlock();
  }, []);

  const dismiss = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      closeInviteFriendsSheet();
      return;
    }
    setDragTransition(true);
    setTranslateY(typeof window === "undefined" ? 480 : Math.max(window.innerHeight, 480));
    closeTimerRef.current = window.setTimeout(() => {
      closeInviteFriendsSheet();
    }, DISMISS_EXIT_MS);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    const unsub = subscribeAndroidHardwareBack(() => dismiss());
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unsub();
      if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (closingRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      t: performance.now(),
    };
    setDragTransition(false);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const endHandleDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || event.pointerId !== start.id) return;
    dragRef.current = null;
    const decision = decideFiltersHandleDrag({
      dx: event.clientX - start.x,
      dy: event.clientY - start.y,
      elapsedMs: performance.now() - start.t,
    });
    if (decision === "dismiss") {
      dismiss();
      return;
    }
    setDragTransition(true);
    setTranslateY(0);
  };

  const onHandlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || event.pointerId !== start.id || closingRef.current) return;
    const dy = event.clientY - start.y;
    const dx = event.clientX - start.x;
    if (dy <= 0 || Math.abs(dx) > dy) {
      setTranslateY(0);
      return;
    }
    setTranslateY(dy);
  };

  if (!host) return null;

  return createPortal(
    <div className="fixed inset-0 z-[110]" role="presentation">
      <button
        type="button"
        className={homeFiltersDismissBackdropClass}
        aria-label="Dismiss invite"
        data-invite-friends-backdrop="true"
        onClick={dismiss}
      />
      <div className="relative z-10 flex h-full w-full items-end justify-center pointer-events-none">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-invite-friends-panel="true"
          className={[
            "pointer-events-auto flex w-full max-w-[640px] flex-col",
            "overflow-hidden rounded-t-[28px] px-4 pb-4",
            homeFiltersSheetSurfaceClass,
          ].join(" ")}
          style={{
            paddingBottom: "calc(var(--safe-area-bottom-layout, 0px) + 16px)",
            transform: translateY > 0 ? `translate3d(0, ${translateY}px, 0)` : undefined,
            transition: dragTransition
              ? `transform ${DISMISS_EXIT_MS}ms cubic-bezier(0.22, 1, 0.32, 1)`
              : undefined,
          }}
        >
          <div className="relative mb-4 flex h-11 shrink-0 items-center justify-center">
            <div
              data-invite-friends-drag-handle="true"
              className="absolute inset-0 flex cursor-grab items-center justify-center touch-none"
              style={{ touchAction: "none" }}
              onPointerDown={onHandlePointerDown}
              onPointerMove={onHandlePointerMove}
              onPointerUp={endHandleDrag}
              onPointerCancel={endHandleDrag}
            >
              <span className="h-1 w-11 rounded-full bg-[var(--text)]/25 app-light:bg-[var(--text)]/35" aria-hidden />
            </div>
            <button
              type="button"
              className="absolute right-0 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text)]/70"
              aria-label="Close invite"
              data-invite-friends-close="true"
              onClick={dismiss}
            >
              <PiX className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <h2 id={titleId} className="text-center text-[16px] font-semibold text-[var(--text)]">
            Invite friends
          </h2>
          <p className="mx-auto mt-1 max-w-[18rem] text-center text-[13px] leading-snug text-[var(--text)]/70">
            Invite people you know so your city has someone to discover.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            {PUBLIC_LINKS.playStore ? (
              <button
                type="button"
                className={actionClass}
                data-invite-friends-play="true"
                onClick={() => void shareInviteTarget(PUBLIC_LINKS.playStore, "EchoToo on Google Play")}
              >
                Google Play
              </button>
            ) : null}
            <button
              type="button"
              className={actionClass}
              data-invite-friends-app-store="true"
              onClick={() => void shareInviteTarget(PUBLIC_LINKS.appStore, "EchoToo on the App Store")}
            >
              App Store
            </button>
            <button
              type="button"
              className={actionClass}
              data-invite-friends-copy="true"
              onClick={() => void copyInviteLink()}
            >
              <PiCopy className="mr-1.5 h-4 w-4" aria-hidden />
              Copy invite link
            </button>
          </div>
        </div>
      </div>
    </div>,
    host
  );
}
