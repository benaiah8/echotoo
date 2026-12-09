/**
 * Incoming follow request row for Messages → Requests.
 * Actions are enabled from the pending follows row. No extra status read.
 */

import { avatarDisplayUrl } from "../../lib/avatarDisplayUrl";
import { isAvatarPresetValue } from "../../lib/avatarPresets";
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
  busy: boolean;
  onAccept: (followerId: string) => void;
  onDecline: (followerId: string) => void;
};

export default function IncomingFollowRequestRow({
  request,
  busy,
  onAccept,
  onDecline,
}: Props) {
  const src = avatarDisplayUrl(request.avatarUrl) ?? null;
  const isPreset = isAvatarPresetValue(request.avatarUrl);
  const name =
    request.displayName?.trim() || request.username?.trim() || "Someone";
  const requestedLabel = formatRequestedAt(request.createdAt);
  const initial = name.slice(0, 1).toUpperCase() || "?";

  return (
    <li className="border-b border-[var(--border)]/50 px-1 py-3">
      <div className="flex w-full max-w-full items-start gap-3">
        <div
          className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[var(--surface-2)] ring-1 ring-[var(--border)]/40"
          aria-hidden
        >
          {src && !isPreset ? (
            <img
              src={src}
              alt=""
              className="h-full w-full object-cover"
              draggable={false}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-sm font-semibold text-[var(--text)]/70">
              {initial}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-[var(--text)]">
            {name}
          </p>
          <p className="mt-0.5 text-[13px] text-[var(--text)]/70">
            Requested to follow you
          </p>
          {requestedLabel ? (
            <p className="mt-0.5 text-[12px] text-[var(--text)]/45">
              {requestedLabel}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => onAccept(request.followerId)}
              className={[
                "inline-flex min-h-11 min-w-[6.5rem] items-center justify-center rounded-full px-4",
                "border border-[var(--brand-glass-border)] bg-[var(--brand)] text-[13px] font-semibold text-[var(--brand-ink)]",
                "transition active:scale-[0.96]",
                "disabled:pointer-events-none disabled:opacity-40",
              ].join(" ")}
            >
              {busy ? "Accepting" : "Accept"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecline(request.followerId)}
              className={[
                "inline-flex min-h-11 min-w-[6.5rem] items-center justify-center rounded-full px-4",
                "border border-[var(--text)]/18 bg-[color-mix(in_oklab,var(--surface)_86%,transparent)] text-[13px] font-semibold text-[var(--text)]",
                "transition active:scale-[0.96]",
                "disabled:pointer-events-none disabled:opacity-40",
              ].join(" ")}
            >
              Decline
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}
