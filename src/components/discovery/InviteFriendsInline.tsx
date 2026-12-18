import { useState } from "react";
import { PiAppStoreLogo, PiCopy, PiGooglePlayLogo } from "react-icons/pi";
import { copyInviteLink, shareInviteTarget } from "../../lib/inviteShare";
import { PUBLIC_LINKS } from "../../lib/publicLinks";

const actionClass = [
  "flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5",
  "border border-[color-mix(in_oklab,var(--text)_16%,transparent)]",
  "bg-[color-mix(in_oklab,var(--text)_6%,transparent)]",
  "text-[10px] font-semibold leading-none text-[var(--text)]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
].join(" ");

/** Compact sharing row for empty states. The sheet remains for other entry points. */
export function InviteFriendsInline() {
  const [open, setOpen] = useState(false);
  const columns = PUBLIC_LINKS.playStore ? "grid-cols-3" : "grid-cols-2";

  return (
    <div className="mt-3 w-full max-w-[16.5rem]" data-invite-friends-inline="true">
      <button
        type="button"
        className="text-[12px] font-semibold text-[var(--text)] underline-offset-2 hover:underline"
        aria-expanded={open}
        data-invite-friends-toggle="true"
        onClick={() => setOpen((value) => !value)}
      >
        Invite friends
      </button>
      {open ? (
        <div className={`mt-2 grid ${columns} gap-1.5`} data-invite-friends-actions="true">
          {PUBLIC_LINKS.playStore ? (
            <button
              type="button"
              className={actionClass}
              data-invite-friends-play="true"
              onClick={() => void shareInviteTarget(PUBLIC_LINKS.playStore, "EchoToo on Google Play")}
            >
              <PiGooglePlayLogo className="h-4 w-4" aria-hidden />
              Google Play
            </button>
          ) : null}
          <button
            type="button"
            className={actionClass}
            data-invite-friends-app-store="true"
            onClick={() => void shareInviteTarget(PUBLIC_LINKS.appStore, "EchoToo on the App Store")}
          >
            <PiAppStoreLogo className="h-4 w-4" aria-hidden />
            App Store
          </button>
          <button
            type="button"
            className={actionClass}
            data-invite-friends-copy="true"
            onClick={() => void copyInviteLink()}
          >
            <PiCopy className="h-4 w-4" aria-hidden />
            Copy link
          </button>
        </div>
      ) : null}
    </div>
  );
}
