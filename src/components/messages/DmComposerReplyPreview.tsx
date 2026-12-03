/**
 * M3.8 — Composer reply preview: thin full border; pill vs rounded by wrap.
 */

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  replyPreviewSecondaryLine,
  type ComposerReplyTarget,
} from "../../lib/messages/messageReply";
import {
  readElementLineHeightPx,
  replyComposerPreviewShapeFromMetrics,
  type ReplyComposerPreviewShape,
} from "../../lib/messages/replyComposerPreviewShape";

type Props = {
  target: ComposerReplyTarget;
  /** Group threads show sender attribution above the quote. */
  showSender: boolean;
  onCancel: () => void;
};

const shellBaseClass = [
  "mb-1.5 flex w-full min-w-0 gap-1.5 overflow-hidden",
  "border border-neutral-900/18",
  "bg-[color-mix(in_oklab,var(--surface)_88%,var(--bg))]",
  "app-dark:border-white/22",
  "app-dark:bg-[color-mix(in_oklab,var(--surface-2)_42%,var(--bg))]",
].join(" ");

export default function DmComposerReplyPreview({
  target,
  showSender,
  onCancel,
}: Props) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [shape, setShape] = useState<ReplyComposerPreviewShape>("pill");
  const secondary = replyPreviewSecondaryLine(target);

  const measure = useCallback(() => {
    const root = contentRef.current;
    if (!root) return;
    const body = root.querySelector(
      "[data-dm-reply-preview-body]"
    ) as HTMLElement | null;
    const lineSample = body ?? root;
    const lineHeightPx = readElementLineHeightPx(lineSample);
    const contentHeightPx = root.getBoundingClientRect().height;
    const hasExplicitNewline = secondary.includes("\n");
    const next = replyComposerPreviewShapeFromMetrics({
      contentHeightPx,
      lineHeightPx,
      hasExplicitNewline,
    });
    setShape((prev) => (prev === next ? prev : next));
  }, [secondary]);

  useLayoutEffect(() => {
    measure();
    const root = contentRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      measure();
    });
    ro.observe(root);
    return () => ro.disconnect();
  }, [measure, showSender, target.messageId, target.senderLabel]);

  const pill = shape === "pill";

  return (
    <div
      className={`${shellBaseClass} ${
        pill
          ? "items-center rounded-full py-1 pl-3 pr-1"
          : "items-start rounded-2xl py-1.5 pl-3 pr-1"
      }`}
      data-dm-reply-preview
      data-dm-reply-preview-shape={shape}
    >
      <div ref={contentRef} className="min-w-0 flex-1 py-0.5">
        {showSender ? (
          <p
            data-dm-reply-preview-sender
            className="truncate text-[11px] font-semibold leading-tight text-[var(--text)]/70"
          >
            {target.senderLabel}
          </p>
        ) : null}
        <p
          data-dm-reply-preview-body
          className={`line-clamp-2 whitespace-pre-wrap break-words text-[13px] font-medium leading-snug text-[var(--text)]/88 ${
            showSender ? "mt-0.5" : ""
          }`}
        >
          {secondary}
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel reply"
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-neutral-900/16 bg-[color-mix(in_oklab,var(--surface-2)_45%,transparent)] text-[var(--text)]/72 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40 app-dark:border-white/20 ${
          pill ? "self-center" : "mt-0.5 self-start"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </button>
    </div>
  );
}
