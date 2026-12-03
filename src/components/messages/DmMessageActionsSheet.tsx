/**
 * M3.4.3 / M4.4 / M6.4A / M7.3C — Compact floating message actions + text-size picker.
 * Vertical placement uses the real message band (composer + visualViewport),
 * not window.innerHeight alone.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  PiCopy,
  PiArrowBendUpLeft,
  PiPencilSimple,
  PiPushPin,
  PiPushPinSlash,
  PiTextT,
  PiCaretLeft,
  PiCheck,
} from "react-icons/pi";
import {
  glassActionSheetIconWrapClass,
  glassActionSheetPillClass,
} from "../../lib/glassActionSheetStyles";
import {
  buildMessageActionUsableViewport,
  estimateMessageActionMenuHeight,
  placeMessageActionMenu,
  readSafeAreaInsets,
  type MenuAnchorRect,
  type MenuViewport,
} from "../../lib/messages/dmMessageActionMenuPosition";
import {
  applyDmMessageTextSize,
  DM_MESSAGE_TEXT_SIZE_LABELS,
  DM_MESSAGE_TEXT_SIZE_OPTIONS,
  getInitialDmMessageTextSize,
  type DmMessageTextSize,
} from "../../lib/messages/dmMessageTextSize";

type Props = {
  open: boolean;
  onClose: () => void;
  anchorRect: MenuAnchorRect | null;
  /** Outgoing bubbles align menu to the end edge. */
  align: "start" | "end";
  canCopy: boolean;
  /** Own text messages only. */
  canEdit?: boolean;
  /** Group admin — pin eligible unpinned message. */
  canPin?: boolean;
  /** Group admin — unpin already-pinned message. */
  canUnpin?: boolean;
  /** Viewer text-size preference (DM + group; not admin-gated). */
  canTextSize?: boolean;
  pinBusy?: boolean;
  onReply: () => void;
  onCopy: () => void;
  onEdit?: () => void;
  onPin?: () => void;
  onUnpin?: () => void;
  /** Optional: dismiss when this scroller moves (menu open only). */
  scrollParent?: HTMLElement | null;
  /**
   * Top of fixed bottom chrome in viewport coords (composer / reply preview).
   * Re-read while open so keyboard / layout changes stay accurate.
   */
  getObstructionTop?: () => number | null;
};

const MENU_WIDTH = 172;

const pillRowClass = [
  "flex h-10 w-full min-w-0 items-center justify-between gap-2 px-2.5 pl-3 pr-1.5",
  glassActionSheetPillClass,
  "text-[var(--text)] text-[13px] font-medium leading-none",
  "transition-[background-color,transform,box-shadow]",
  "hover:bg-[var(--glass-active-bg)] active:scale-[0.99]",
  "outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40",
  "disabled:opacity-50 disabled:pointer-events-none",
].join(" ");

function readUsableViewport(
  getObstructionTop?: () => number | null
): MenuViewport | null {
  if (typeof window === "undefined") return null;
  const rootStyle =
    typeof document !== "undefined"
      ? getComputedStyle(document.documentElement)
      : null;
  const safe = readSafeAreaInsets(rootStyle);
  const vv = window.visualViewport;
  return buildMessageActionUsableViewport({
    windowWidth: window.innerWidth,
    windowHeight: window.innerHeight,
    visualViewport: vv
      ? {
          offsetTop: vv.offsetTop,
          height: vv.height,
          width: vv.width,
        }
      : null,
    safe,
    obstructionTop: getObstructionTop?.() ?? null,
  });
}

export default function DmMessageActionsSheet({
  open,
  onClose,
  anchorRect,
  align,
  canCopy,
  canEdit = false,
  canPin = false,
  canUnpin = false,
  canTextSize = false,
  pinBusy = false,
  onReply,
  onCopy,
  onEdit,
  onPin,
  onUnpin,
  scrollParent = null,
  getObstructionTop,
}: Props) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<"actions" | "textSize">("actions");
  const [selectedSize, setSelectedSize] = useState<DmMessageTextSize>(() =>
    getInitialDmMessageTextSize()
  );
  const [menuHeight, setMenuHeight] = useState(() =>
    estimateMessageActionMenuHeight({
      canCopy,
      canEdit,
      canPin,
      canUnpin,
      canTextSize,
      panel: "actions",
    })
  );
  const [viewport, setViewport] = useState<MenuViewport | null>(null);

  const pinRow = canPin || canUnpin ? 1 : 0;
  const textSizeRow = canTextSize ? 1 : 0;
  const rowCount =
    panel === "textSize"
      ? 4
      : 1 + (canCopy ? 1 : 0) + (canEdit ? 1 : 0) + pinRow + textSizeRow;

  // Opening a fresh menu always starts on primary actions.
  useEffect(() => {
    if (!open) {
      setPanel("actions");
      return;
    }
    setPanel("actions");
    setSelectedSize(getInitialDmMessageTextSize());
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    setViewport(readUsableViewport(getObstructionTop));
    const el = menuRef.current;
    if (!el) return;
    const h = el.getBoundingClientRect().height;
    if (h > 0) setMenuHeight(h);
  }, [open, rowCount, panel, getObstructionTop, anchorRect]);

  useEffect(() => {
    if (!open) {
      setMenuHeight(
        estimateMessageActionMenuHeight({
          canCopy,
          canEdit,
          canPin,
          canUnpin,
          canTextSize,
          panel: "actions",
        })
      );
      return;
    }
    const refresh = () => {
      setViewport(readUsableViewport(getObstructionTop));
      const el = menuRef.current;
      if (el) {
        const h = el.getBoundingClientRect().height;
        if (h > 0) setMenuHeight(h);
      }
    };
    refresh();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (panel === "textSize") {
          setPanel("actions");
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", refresh);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", refresh);
    vv?.addEventListener("scroll", refresh);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", refresh);
      vv?.removeEventListener("resize", refresh);
      vv?.removeEventListener("scroll", refresh);
    };
  }, [
    open,
    onClose,
    getObstructionTop,
    canCopy,
    canEdit,
    canPin,
    canUnpin,
    canTextSize,
    panel,
  ]);

  useEffect(() => {
    if (!open || !scrollParent) return;
    const onScroll = () => onClose();
    scrollParent.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scrollParent.removeEventListener("scroll", onScroll);
    };
  }, [open, onClose, scrollParent]);

  const placement = useMemo(() => {
    if (!open || !anchorRect || !viewport) return null;
    return placeMessageActionMenu({
      anchor: anchorRect,
      viewport,
      menuWidth: MENU_WIDTH,
      menuHeight,
      align,
      gapPx: 8,
    });
  }, [open, anchorRect, align, menuHeight, viewport]);

  if (!open || typeof document === "undefined" || !placement) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120]"
      role="presentation"
      data-dm-message-actions-sheet
      data-dm-message-actions-floating
      data-dm-message-actions-rows={String(rowCount)}
      data-dm-message-actions-panel={panel}
    >
      <button
        type="button"
        className="absolute inset-0 border-0 bg-black/[0.12] app-dark:bg-black/22"
        aria-label="Close message actions"
        onClick={onClose}
      />
      <div
        ref={menuRef}
        role="menu"
        aria-label={
          panel === "textSize" ? "Message text size" : "Message actions"
        }
        data-dm-message-actions-placement={placement.placement}
        className="absolute z-10 flex flex-col gap-1.5"
        style={{
          top: placement.top,
          left: placement.left,
          width: MENU_WIDTH,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {panel === "textSize" ? (
          <>
            <button
              type="button"
              role="menuitem"
              data-dm-message-action-pill="text-size-back"
              onClick={() => setPanel("actions")}
              className={pillRowClass}
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <PiCaretLeft size={14} aria-hidden />
                <span>Back</span>
              </span>
            </button>
            {DM_MESSAGE_TEXT_SIZE_OPTIONS.map((size) => {
              const selected = selectedSize === size;
              return (
                <button
                  key={size}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  data-dm-message-action-pill={`text-size-${size}`}
                  data-dm-message-text-size-selected={
                    selected ? "true" : "false"
                  }
                  onClick={() => {
                    applyDmMessageTextSize(size);
                    setSelectedSize(size);
                    onClose();
                  }}
                  className={pillRowClass}
                >
                  <span>{DM_MESSAGE_TEXT_SIZE_LABELS[size]}</span>
                  <span className={glassActionSheetIconWrapClass} aria-hidden>
                    {selected ? <PiCheck size={14} /> : null}
                  </span>
                </button>
              );
            })}
          </>
        ) : (
          <>
            <button
              type="button"
              role="menuitem"
              data-dm-message-action-pill="reply"
              onClick={() => onReply()}
              className={pillRowClass}
            >
              <span>Reply</span>
              <span className={glassActionSheetIconWrapClass} aria-hidden>
                <PiArrowBendUpLeft size={14} />
              </span>
            </button>
            {canCopy ? (
              <button
                type="button"
                role="menuitem"
                data-dm-message-action-pill="copy"
                onClick={() => onCopy()}
                className={pillRowClass}
              >
                <span>Copy</span>
                <span className={glassActionSheetIconWrapClass} aria-hidden>
                  <PiCopy size={14} />
                </span>
              </button>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                role="menuitem"
                data-dm-message-action-pill="edit"
                onClick={() => onEdit?.()}
                className={pillRowClass}
              >
                <span>Edit</span>
                <span className={glassActionSheetIconWrapClass} aria-hidden>
                  <PiPencilSimple size={14} />
                </span>
              </button>
            ) : null}
            {canPin ? (
              <button
                type="button"
                role="menuitem"
                data-dm-message-action-pill="pin"
                disabled={pinBusy}
                onClick={() => onPin?.()}
                className={pillRowClass}
              >
                <span>Pin</span>
                <span className={glassActionSheetIconWrapClass} aria-hidden>
                  <PiPushPin size={14} />
                </span>
              </button>
            ) : null}
            {canUnpin ? (
              <button
                type="button"
                role="menuitem"
                data-dm-message-action-pill="unpin"
                disabled={pinBusy}
                onClick={() => onUnpin?.()}
                className={pillRowClass}
              >
                <span>Unpin</span>
                <span className={glassActionSheetIconWrapClass} aria-hidden>
                  <PiPushPinSlash size={14} />
                </span>
              </button>
            ) : null}
            {canTextSize ? (
              <button
                type="button"
                role="menuitem"
                data-dm-message-action-pill="text-size"
                onClick={() => {
                  setSelectedSize(getInitialDmMessageTextSize());
                  setPanel("textSize");
                }}
                className={pillRowClass}
              >
                <span>Text size</span>
                <span className={glassActionSheetIconWrapClass} aria-hidden>
                  <PiTextT size={14} />
                </span>
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
