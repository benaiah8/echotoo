import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import SharedPostMessageCard from "./SharedPostMessageCard";

const longTitle = "Evening walk along the river with a very long event title that must stay inside the card";

describe("SharedPostMessageCard layout", () => {
  it("renders an ordinary event without a Duo label or type icon", () => {
    const html = renderToStaticMarkup(
      createElement(SharedPostMessageCard, {
        status: "ready",
        data: {
          id: "post-1",
          post_type: "hangout",
          caption: longTitle,
          cover_url: "https://example.com/cover.jpg",
          location_name: "Park",
          schedule_label: "Today",
        },
      })
    );
    expect(html).not.toContain("Duo comment");
    expect(html).toContain("Event");
    expect(html).toContain("Today");
    expect(html).toContain(longTitle);
    expect(html).toContain("See post");
    expect(html).toContain("line-clamp-2");
    expect(html).toContain("self-stretch");
    expect(html).not.toContain("Duo comment");
  });

  it("renders a post type label without inventing a date", () => {
    const html = renderToStaticMarkup(
      createElement(SharedPostMessageCard, {
        status: "ready",
        data: {
          id: "post-2",
          post_type: "experience",
          caption: "Quiet cafe",
          cover_url: null,
          location_name: null,
          schedule_label: null,
        },
      })
    );
    expect(html).toContain("Post");
    expect(html).not.toContain("Today");
    expect(html).not.toContain("Duo comment");
  });

  it("keeps an unavailable post free of caption and media", () => {
    const html = renderToStaticMarkup(
      createElement(SharedPostMessageCard, {
        status: "unavailable",
        fallbackPostType: "experience",
      })
    );
    expect(html).toContain("unavailable");
    expect(html).not.toContain("Evening walk");
    expect(html).not.toContain("Duo comment");
    expect(html).not.toContain("object-cover");
  });
});

describe("SharedPostMessageCard source", () => {
  const src = readFileSync(
    join(__dirname, "SharedPostMessageCard.tsx"),
    "utf8"
  );

  it("uses a cover thumbnail and no type icon chip", () => {
    expect(src).toContain("RailCardImageBackdrop");
    expect(src).toContain("compact");
    expect(src).not.toContain("PostTypeMetaChip");
    expect(src).not.toContain("PiCalendarBlank");
    expect(src).toContain("schedule_label");
  });
});

describe("DirectMessagePage Duo comment placement", () => {
  const page = readFileSync(
    join(__dirname, "../../pages/messages/DirectMessagePage.tsx"),
    "utf8"
  );

  it("places the Duo label before the comment bubble and not on the card", () => {
    const sharedStart = page.indexOf("const bubbleBody = isSharedPost ? (");
    expect(sharedStart).toBeGreaterThan(-1);
    const shared = page.slice(sharedStart);
    const labelAt = shared.indexOf("Duo comment");
    const noteAt = shared.indexOf("{sharedNote ? (");
    const cardAt = shared.indexOf("<SharedPostMessageCard");
    expect(labelAt).toBeGreaterThan(-1);
    expect(noteAt).toBeGreaterThan(labelAt);
    expect(cardAt).toBeGreaterThan(noteAt);
    expect(shared).toContain("duoCommentFrameClass");
    expect(page).toContain(
      "min-w-0 max-w-full rounded-[calc(1.15rem+1.5px)] bg-[linear-gradient(115deg,#f97316_0%,#eab308_20%,#22c55e_40%,#22d3ee_60%,#3b82f6_80%,#a855f7_100%)] p-[1.5px]"
    );
    expect(page).toContain("#f97316_0%,#eab308_20%,#22c55e_40%,#22d3ee_60%,#3b82f6_80%,#a855f7_100%");
    expect(page).toContain("bg-[var(--bg)]");
    expect(page).toContain("duoCommentBubbleClass(mine)");
    expect(page).not.toContain("from-orange-500 via-amber-400 to-yellow-300");
    expect(shared).not.toContain("duoComment=");
    expect(page).toContain('snap.origin === "duo"');
  });

  it("leaves ordinary text bubbles on the existing class", () => {
    expect(page).toContain("function dmTextBubbleClass");
    expect(page).toContain("<div className={dmTextBubbleClass(mine)}>");
  });

  it("M7.2/M7.3B: primary bubble uses --dm-bubble-font-size (14px fallback)", () => {
    const helperStart = page.indexOf("function dmTextBubbleClass");
    const helperEnd = page.indexOf("function duoCommentBubbleClass");
    expect(helperStart).toBeGreaterThan(-1);
    expect(helperEnd).toBeGreaterThan(helperStart);
    const helper = page.slice(helperStart, helperEnd);
    expect(helper).toContain(
      "text-[length:var(--dm-bubble-font-size,14px)] leading-snug"
    );
    expect(helper).not.toContain("text-[15px]");
    // Shared-post notes + Duo comments reuse the same helper.
    expect(page).toContain("duoCommentBubbleClass(mine)");
    expect(page).toContain("return dmTextBubbleClass(mine)");
    expect(page).toContain('className="whitespace-pre-wrap break-words"');
    // Composer and reply quote sizes stay independent of the bubble default.
    expect(page).toContain("text-base text-[var(--text)]");
    const replyQuote = readFileSync(
      join(__dirname, "DmReplyQuote.tsx"),
      "utf8"
    );
    expect(replyQuote).toContain("text-[11px]");
    expect(replyQuote).toContain("text-[12px] leading-snug");
  });

  it("caps the message cluster without changing sent or received alignment", () => {
    expect(page).toContain(
      "flex min-w-0 max-w-[min(100%,79%,20.35rem)] flex-col gap-1"
    );
    expect(page).toContain('mine ? "justify-end" : "justify-start"');
    expect(page).toContain('mine ? "items-end" : "items-start"');
    expect(page).toContain('mine ? "flex-row-reverse" : "flex-row"');
    expect(page).toContain("min-w-[44px]");
    expect(page).toContain(
      'flex min-w-0 max-w-full items-start gap-1.5'
    );
    expect(page).toContain('flex min-w-0 max-w-full flex-col gap-1.5');
  });

  it("keeps a long Duo note inside the capped frame", () => {
    const frame = page.slice(
      page.indexOf("const duoCommentFrameClass"),
      page.indexOf("function sharedPostNote")
    );
    expect(frame).toContain("min-w-0 max-w-full");
    expect(frame).not.toContain("w-max");
    expect(frame).not.toContain("min-w-max");
    const note = page.slice(
      page.indexOf("duoCommentBubbleClass(mine)"),
      page.indexOf("<SharedPostMessageCard")
    );
    expect(note).toContain("whitespace-pre-wrap break-words");
  });
});
