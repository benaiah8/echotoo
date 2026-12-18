/**
 * Compact incoming follow request row for Messages → Requests.
 */

import { PiCheck, PiX } from "react-icons/pi";
import Avatar from "../ui/Avatar";
import type { IncomingFollowRow } from "../../lib/incomingFollowRequests";

function formatRequestedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type Props = {
  request: IncomingFollowRow;
  pendingAction: "accept" | "decline" | null;
  onAccept: (followerId: string) => void;
  onDecline: (followerId: string) => void;
};

const iconButton =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40";

export default function IncomingFollowRequestRow({
  request,
  pendingAction,
  onAccept,
  onDecline,
}: Props) {
  const name = request.displayName?.trim() || request.username?.trim() || "";
  const requestedLabel = formatRequestedAt(request.createdAt);
  const busy = pendingAction !== null;

  return (
    <li className="border-b border-[var(--border)]/50 px-1 py-2">
      <div className="flex w-full max-w-full items-center gap-3">
        <div className="relative h-11 w-11 shrink-0" aria-hidden>
          {name ? (
            <Avatar
              url={request.avatarUrl}
              echoPreset={request.echoPreset}
              name={name}
              userId={request.userId}
              size={44}
              className="ring-1 ring-[var(--border)]/40"
              disableInnerPointer
            />
          ) : (
            <div className="flex h-11 w-11 animate-pulse items-center justify-center rounded-full bg-[var(--surface-2)] text-sm font-semibold text-[var(--text)]/70 ring-1 ring-[var(--border)]/40" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          {name ? (
            <p className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {name}
            </p>
          ) : (
            <div
              className="h-4 w-24 animate-pulse rounded bg-[var(--surface-2)]"
              aria-hidden
            />
          )}
          <p className="truncate text-[13px] leading-snug text-[var(--text)]/70">
            Follow request
            {requestedLabel ? ` · ${requestedLabel}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            aria-busy={pendingAction === "accept"}
            aria-label={
              pendingAction === "accept" ? "Accepting request" : "Accept"
            }
            onClick={() => onAccept(request.followerId)}
            className={`${iconButton} border border-[var(--brand-glass-border)] bg-[var(--brand)] text-[var(--brand-ink)]`}
          >
            <PiCheck
              className={`h-5 w-5 ${pendingAction === "accept" ? "animate-pulse" : ""}`}
              aria-hidden
            />
          </button>
          <button
            type="button"
            disabled={busy}
            aria-busy={pendingAction === "decline"}
            aria-label={
              pendingAction === "decline" ? "Declining request" : "Decline"
            }
            onClick={() => onDecline(request.followerId)}
            className={`${iconButton} border border-[var(--text)]/18 bg-[color-mix(in_oklab,var(--surface)_86%,transparent)] text-[var(--text)]`}
          >
            <PiX
              className={`h-5 w-5 ${pendingAction === "decline" ? "animate-pulse" : ""}`}
              aria-hidden
            />
          </button>
        </div>
      </div>
    </li>
  );
}
