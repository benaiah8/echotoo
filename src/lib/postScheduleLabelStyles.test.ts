import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  feedScheduleLabelUsesPill,
  getPostScheduleLabelClasses,
  getPostScheduleLabelTextClass,
} from "./postScheduleLabelStyles";
import type { PostScheduleLabelKind } from "./postScheduleLabel";

const KINDS: PostScheduleLabelKind[] = [
  "today",
  "tomorrow",
  "next_weekday",
  "in_days",
  "passed",
  "posted_ago",
];

describe("postScheduleLabelStyles semantic buckets", () => {
  it("maps every kind for feed / rail / text surfaces", () => {
    for (const kind of KINDS) {
      expect(getPostScheduleLabelClasses(kind, "feed")).toBeTruthy();
      expect(getPostScheduleLabelClasses(kind, "rail")).toBeTruthy();
      expect(getPostScheduleLabelTextClass(kind)).toBeTruthy();
    }
  });

  it("Today stays green; Tomorrow uses blue tokens", () => {
    const feedToday = getPostScheduleLabelClasses("today", "feed");
    const feedTomorrow = getPostScheduleLabelClasses("tomorrow", "feed");
    expect(feedToday).toContain("bg-green-500/20");
    expect(feedToday).toContain("text-green-600");
    expect(feedTomorrow).toContain("bg-[var(--blue-bg)]");
    expect(feedTomorrow).toContain("text-[var(--blue-text)]");
    expect(feedTomorrow).toContain("border-[var(--blue-border)]");
    expect(feedTomorrow).not.toContain("amber");

    expect(getPostScheduleLabelTextClass("today")).toContain("text-green-600");
    expect(getPostScheduleLabelTextClass("tomorrow")).toContain(
      "text-[var(--blue-text)]",
    );
  });

  it("named weekdays stay violet and long-range dates use subtle amber", () => {
    for (const surface of ["feed", "rail"] as const) {
      const weekday = getPostScheduleLabelClasses("next_weekday", surface);
      const longRange = getPostScheduleLabelClasses("in_days", surface);
      expect(weekday).toContain("text-violet-700");
      expect(weekday).toContain("app-dark:text-violet-300");
      expect(weekday).not.toContain("amber");
      expect(longRange).toContain("text-amber-800");
      expect(longRange).toContain("app-dark:text-amber-200");
      expect(longRange).toContain("bg-amber-500/15");
      expect(longRange).not.toContain("violet");
      expect(longRange).not.toContain("green-500");
      expect(longRange).not.toContain("blue-bg");
      expect(longRange).not.toContain("bg-[var(--text)]/8");
      expect(longRange).not.toBe(weekday);
    }
    const coverWeekday = getPostScheduleLabelClasses("next_weekday", "railCover");
    const coverLong = getPostScheduleLabelClasses("in_days", "railCover");
    expect(coverWeekday).toContain("violet");
    expect(coverWeekday).not.toContain("amber");
    expect(coverLong).toContain("border-amber-600/40");
    expect(coverLong).toContain("app-dark:border-amber-300/40");
    expect(coverLong).toContain("text-[var(--text)]");
    expect(coverLong).not.toContain("violet");
    expect(coverLong).not.toBe(coverWeekday);
    const textWeekday = getPostScheduleLabelTextClass("next_weekday");
    const textLong = getPostScheduleLabelTextClass("in_days");
    expect(textWeekday).toContain("text-violet-700");
    expect(textWeekday).toContain("app-dark:text-violet-300");
    expect(textLong).toContain("text-amber-800");
    expect(textLong).toContain("app-dark:text-amber-200");
    expect(textLong).not.toContain("violet");
    expect(textLong).not.toContain("rounded-md");
  });

  it("passed is muted gray; posted_ago stays plain non-pill", () => {
    const passed = getPostScheduleLabelClasses("passed", "feed");
    const age = getPostScheduleLabelClasses("posted_ago", "feed");
    expect(passed).toContain("bg-gray-500/10");
    expect(passed).toContain("italic");
    expect(age).toContain("text-[var(--text)]/45");
    expect(age).not.toContain("rounded-md");
    expect(age).not.toContain("border");
    expect(feedScheduleLabelUsesPill("passed")).toBe(true);
    expect(feedScheduleLabelUsesPill("posted_ago")).toBe(false);
  });

  it("PostDetailBody uses shared text helper, not a local color map", () => {
    const body = readFileSync(
      join(process.cwd(), "src/components/detail/PostDetailBody.tsx"),
      "utf8",
    );
    expect(body).toContain("getPostScheduleLabelTextClass");
    expect(body).not.toContain("detailHeaderScheduleLabelClass");
    expect(body).not.toContain("text-amber-600");
  });
});
