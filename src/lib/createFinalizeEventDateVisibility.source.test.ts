/**
 * Create Finalize Event date prominence + optional date reminder (UI only).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CREATE_EVENT_DATE_REMINDER_COPY } from "../components/create/CreateFinalizeCaptionMetaActions";

function readRepo(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("CreateFinalize Event date visibility", () => {
  const caption = () =>
    readRepo("src/components/create/CreateFinalizeCaptionMetaActions.tsx");
  const page = () => readRepo("src/pages/CreateFinalizePage.tsx");

  it("Event date pill uses semibold + solid brand yellow highlight while reminder shows", () => {
    const src = caption();
    expect(src).toContain("dateActionPillLayout");
    expect(src).toContain("font-semibold");
    expect(src).toContain("dateActionPillReminderClass");
    expect(src).toContain("bg-[var(--brand)]");
    expect(src).toContain("text-[var(--brand-ink)]");
    expect(src).toContain("[&_svg]:text-[var(--brand-ink)]");
    expect(src).toContain("data-create-event-date-action");
    expect(src).toContain("[&_svg]:h-[18px] [&_svg]:w-[18px]");
    expect(src).toContain("showEventDateReminder");
    // Reminder fill must not share a class string with bg-transparent.
    const reminderConst = src.slice(
      src.indexOf("const dateActionPillReminderClass"),
      src.indexOf("export const CREATE_EVENT_DATE_REMINDER_COPY"),
    );
    expect(reminderConst).toContain("bg-[var(--brand)]");
    expect(reminderConst).not.toContain("bg-transparent");
    // Unrelated action pills stay medium weight via shared base.
    expect(src).toContain(
      'text-[12px] font-medium leading-tight shadow-none transition-[background-color,border-color,color]',
    );
  });

  it("reminder sits above metadata toolbar with exact one-line yellow copy", () => {
    const src = caption();
    expect(CREATE_EVENT_DATE_REMINDER_COPY).toBe(
      "Is this an event? Don't forget to add a date.",
    );
    expect(src).toContain("CREATE_EVENT_DATE_REMINDER_COPY");
    expect(src).toContain("data-create-event-date-reminder");
    expect(src).toContain("text-[var(--brand-readable)]");
    expect(src).toContain("app-dark:text-[var(--brand)]");
    expect(src).toContain("captionHasText && !hasSchedule && !dateSheetOpen");
    expect(src).not.toContain('postType === "hangout"');
    expect(src).not.toContain("createPostType");
    expect(src).not.toMatch(/rounded-\[|alert|banner/i);

    const reminderIdx = src.indexOf("data-create-event-date-reminder");
    const toolbarIdx = src.indexOf('aria-label="Post details"');
    const dateActionIdx = src.indexOf("data-create-event-date-action");
    expect(reminderIdx).toBeGreaterThan(-1);
    expect(toolbarIdx).toBeGreaterThan(reminderIdx);
    expect(dateActionIdx).toBeGreaterThan(toolbarIdx);
  });

  it("reminder and Event date pill reuse onDateClick", () => {
    const src = caption();
    const reminderIdx = src.indexOf("data-create-event-date-reminder");
    const reminderBlock = src.slice(reminderIdx, reminderIdx + 450);
    expect(reminderBlock).toContain("onDateClick()");
    expect(src).toMatch(
      /data-create-event-date-action[\s\S]*?onDateClick\(\)/,
    );
  });

  it("page passes captionHasText from trimmed caption", () => {
    const src = page();
    expect(src).toContain("captionHasText");
    expect(src).toContain("caption.trim().length > 0");
    expect(src).toContain("captionHasText,");
  });

  it("publish warnings stay hashtag-only; date remains optional", () => {
    const src = page();
    expect(src).toContain("Soft hashtag nudge only");
    expect(src).toMatch(
      /function getFinalizePublishWarnings\([\s\S]*?if \(!missingHashtags\) return \[\];/,
    );
    expect(src).not.toMatch(
      /function getFinalizePublishWarnings\([\s\S]*?key:\s*"dates"/,
    );
  });
});
