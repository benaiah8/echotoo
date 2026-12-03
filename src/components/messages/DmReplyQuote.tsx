/**
 * M3.4 — Compact in-bubble reply quote from server reply_snapshot only.
 */

import type { MessageReplySnapshot } from "../../lib/messages/messageReply";
import { replyQuoteSecondaryFromSnapshot } from "../../lib/messages/messageReply";

type Props = {
  snapshot: MessageReplySnapshot;
  senderLabel: string;
  mine: boolean;
  /**
   * loaded — parent in window (tap scrolls).
   * not_loaded — parent id known but not in page (no fetch; tap hints).
   * unavailable — deleted / no parent id (snapshot may remain).
   */
  originalStatus: "loaded" | "not_loaded" | "unavailable";
  onActivate?: () => void;
};

export default function DmReplyQuote({
  snapshot,
  senderLabel,
  mine,
  originalStatus,
  onActivate,
}: Props) {
  const secondary = replyQuoteSecondaryFromSnapshot(snapshot);
  const interactive = typeof onActivate === "function";

  const body = (
    <>
      <p
        className={`truncate text-[11px] font-semibold leading-tight ${
          mine
            ? "text-neutral-800/75 app-dark:text-[var(--text)]/72"
            : "text-[var(--text)]/68"
        }`}
      >
        {senderLabel}
      </p>
      <p
        className={`mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[12px] leading-snug ${
          mine
            ? "text-neutral-800/58 app-dark:text-[var(--text)]/55"
            : "text-[var(--text)]/50"
        }`}
      >
        {secondary}
      </p>
      {originalStatus === "unavailable" ? (
        <p
          className={`mt-1 text-[10px] leading-none ${
            mine
              ? "text-neutral-700/45 app-dark:text-[var(--text)]/40"
              : "text-[var(--text)]/38"
          }`}
        >
          Original unavailable
        </p>
      ) : null}
    </>
  );

  const shellClass = [
    "mb-1.5 w-full min-w-0 rounded-[0.85rem] border-l-[3px] px-2.5 py-1.5 text-left",
    mine
      ? "border-l-amber-700/35 bg-black/[0.04] app-dark:border-l-amber-200/35 app-dark:bg-black/20"
      : "border-l-[var(--text)]/28 bg-black/[0.04] app-dark:border-l-white/30 app-dark:bg-white/[0.06]",
    interactive
      ? "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
      : "",
  ].join(" ");

  if (interactive) {
    return (
      <button
        type="button"
        className={shellClass}
        data-dm-reply-quote
        aria-label={
          originalStatus === "loaded"
            ? "Go to original message"
            : originalStatus === "not_loaded"
              ? "Original message not loaded"
              : "Original message unavailable"
        }
        onClick={(e) => {
          e.stopPropagation();
          onActivate();
        }}
      >
        {body}
      </button>
    );
  }

  return (
    <div className={shellClass} data-dm-reply-quote>
      {body}
    </div>
  );
}
