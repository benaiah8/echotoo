/**
 * M6.5A / M6.5B.2 — Compact expandable "Pinned · N" strip under the group header.
 * Loaded pin previews jump via parent; unloaded uses a toast fallback (no paging).
 */

import { PiCaretDown, PiPushPin } from "react-icons/pi";
import type { GroupMessagePinRow } from "../../api/services/messaging";
import { pinPreviewPrimaryLine } from "../../lib/messages/groupMessagePins";

type Props = {
  pins: GroupMessagePinRow[];
  expanded: boolean;
  onToggleExpand: () => void;
  onCollapse: () => void;
  /** Pull under the header pill when this is the first docked panel. */
  tuckUnderHeader?: boolean;
  /** Navigate to a pinned message (loaded scroll or unloaded fallback). */
  onSelectPin?: (pin: GroupMessagePinRow) => void;
};

export default function DmGroupPinnedMessagesStrip({
  pins,
  expanded,
  onToggleExpand,
  onCollapse,
  tuckUnderHeader = true,
  onSelectPin,
}: Props) {
  if (pins.length === 0) return null;

  const count = Math.min(pins.length, 5);
  const visible = pins.slice(0, 5);

  return (
    <>
      {expanded ? (
        <button
          type="button"
          aria-label="Collapse pinned messages"
          className="fixed inset-0 z-[28] cursor-default border-0 bg-transparent"
          onClick={onCollapse}
        />
      ) : null}
      <div
        className={[
          "relative z-[29] overflow-hidden rounded-t-none rounded-b-2xl border-x border-b border-[var(--bottom-tab-border)] border-t-0 bg-[var(--glass-bg)] shadow-[0_2px_10px_rgba(0,0,0,0.08)] backdrop-blur-[var(--glass-blur)] [-webkit-backdrop-filter:blur(var(--glass-blur))] app-dark:shadow-[0_2px_12px_rgba(0,0,0,0.22)]",
          tuckUnderHeader ? "-mt-3" : "mt-0",
        ].join(" ")}
        data-dm-group-pins-strip
        data-dm-group-pins-expanded={expanded ? "true" : "false"}
        data-dm-group-pins-count={String(count)}
      >
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex w-full min-w-0 items-center gap-2 px-3.5 py-2 text-left outline-none transition-colors hover:bg-[var(--glass-active-bg)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400/35"
          aria-expanded={expanded}
          aria-controls="dm-group-pins-list"
          data-dm-group-pins-toggle
        >
          <PiPushPin
            className="h-3.5 w-3.5 shrink-0 text-[var(--text)]/55"
            aria-hidden
          />
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium leading-none text-[var(--text)]/80">
            Pinned · {count}
          </span>
          <PiCaretDown
            className={[
              "h-3.5 w-3.5 shrink-0 text-[var(--text)]/45 transition-transform",
              expanded ? "rotate-180" : "",
            ].join(" ")}
            aria-hidden
          />
        </button>

        {expanded ? (
          <ul
            id="dm-group-pins-list"
            role="list"
            className="border-t border-[var(--bottom-tab-border)]/70 px-1.5 pb-1.5 pt-0.5"
            data-dm-group-pins-list
          >
            {visible.map((pin) => {
              const line = pinPreviewPrimaryLine(pin);
              return (
                <li
                  key={pin.message_id}
                  className="min-w-0"
                  data-dm-group-pin-row={pin.message_id}
                  data-dm-group-pin-kind={pin.message_kind}
                >
                  <button
                    type="button"
                    className="flex min-h-10 w-full min-w-0 items-center truncate rounded-xl px-2.5 py-2 text-left text-[12px] leading-snug text-[var(--text)]/78 outline-none transition-colors hover:bg-[var(--glass-active-bg)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400/35 active:bg-[var(--glass-active-bg)]"
                    data-dm-group-pin-jump={pin.message_id}
                    aria-label={`Go to pinned message: ${line}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPin?.(pin);
                    }}
                  >
                    <span className="truncate">{line}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </>
  );
}
