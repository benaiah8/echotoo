/**
 * M3.4 — Long-press / context-menu target for a single message bubble.
 * Cancels hold when the pointer moves (scroll/swipe); one sheet via parent state.
 */

import type { ReactNode } from "react";
import { useCallback } from "react";
import { useLongPressActions } from "../../hooks/useLongPressActions";
import { hapticImpactLight } from "../../lib/hapticsLight";

type Props = {
  disabled?: boolean;
  onOpenActions: () => void;
  children: ReactNode;
  className?: string;
};

export default function DmMessageActionTarget({
  disabled = false,
  onOpenActions,
  children,
  className = "",
}: Props) {
  const handleLongPress = useCallback(() => {
    void hapticImpactLight();
    onOpenActions();
  }, [onOpenActions]);

  const {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onContextMenu,
    allowClick,
    pressed,
  } = useLongPressActions({
    onLongPress: handleLongPress,
    disabled,
  });

  return (
    <div
      className={`min-w-0 max-w-full touch-manipulation ${
        pressed ? "opacity-90" : ""
      } ${className}`}
      data-dm-message-action-target
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={onContextMenu}
      // M5.6A: block bubble short-tap (e.g. open image) after long-press / scroll cancel.
      onClickCapture={(e) => {
        if (allowClick()) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}
