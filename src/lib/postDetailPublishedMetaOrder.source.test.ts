/**
 * Published Post Detail metadata order (Hangout + Experience, modal + full-page).
 * Shared body: PostDetailBody — Special Notes → Caption → Location → Schedule → Tags → Rating.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("postDetailPublishedMetaOrder", () => {
  const body = read("components/detail/PostDetailBody.tsx");

  it("orders Special Notes → Caption → Location → Schedule → Tags → Rating", () => {
    const notes = body.indexOf(
      "{!composeFinalizeShell && publishedV4KeyDetailValues.length > 0 ? (",
    );
    const captionPublished = body.indexOf(
      ") : post.caption ? (\n          <p className=\"mt-3 whitespace-pre-wrap",
    );
    const location = body.indexOf('data-location-section');
    const schedule = body.indexOf("Schedule / Date");
    const tags = body.indexOf("data-hashtag-row");
    const rating = body.indexOf("<PostRatingSummary");

    expect(notes).toBeGreaterThan(-1);
    expect(captionPublished).toBeGreaterThan(notes);
    expect(location).toBeGreaterThan(captionPublished);
    expect(schedule).toBeGreaterThan(location);
    expect(tags).toBeGreaterThan(schedule);
    expect(rating).toBeGreaterThan(tags);
  });

  it("keeps location scroll marker and hashtag row; omits empty via existing gates", () => {
    expect(body).toContain('data-location-section');
    expect(body).toContain("PostV4LocationReadOnly");
    expect(body).toContain("PostV4KeyDetailsReadOnly");
    expect(body).toContain("PostCaptionText");
    expect(body).toContain("data-hashtag-row");
    expect(body).toContain("publishedCarrierSlot0Location ?");
    expect(body).toContain("publishedV4KeyDetailValues.length > 0");
    expect(body).toContain("tags.length > 0");
    expect(body).toContain("showScheduleBlock &&");
  });

  it("does not duplicate published location or Special Notes blocks", () => {
    expect(body.match(/data-location-section/g)?.length).toBe(1);
    expect(
      body.match(/<PostV4KeyDetailsReadOnly\b/g)?.length,
    ).toBe(1);
    expect(body.match(/<PostV4LocationReadOnly\b/g)?.length).toBe(1);
  });

  it("keeps Create/Finalize caption branch and Interest Preferences wiring", () => {
    expect(body).toContain("composeFinalizeCaption ?");
    expect(body).toContain("create-finalize-caption-anchor");
    expect(body).toContain("PostInterestPreferencesHost");
    expect(body).toContain("showInterestPreferences");
    expect(body).toContain("normalizePostInterestTags(post.tags)");
    expect(body).toContain("!composeFinalizeShell &&");
  });

  it("Hangout and Experience modal/full-page share PostDetailBody", () => {
    expect(read("components/PostDetailModal.tsx")).toContain("PostDetailBody");
    expect(read("pages/HangoutPage.tsx")).toContain("PostDetailBody");
    expect(read("pages/ExperiencePage.tsx")).toContain("PostDetailBody");
    expect(body).toContain(
      'const detailPostType = post.type === "hangout" ? "hangout" : "experience"',
    );
  });
});
