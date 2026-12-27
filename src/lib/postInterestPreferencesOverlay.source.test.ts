/**
 * Phase 4E.3 — PostInterestPreferencesOverlay source contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_INTEREST_PREFERENCES,
  INTEREST_PREF_TAG_ARRAY_MAX,
} from "./interestPreferences";
import {
  applyPostInterestActionToDraft,
  normalizePostInterestTags,
} from "./postInterestPreferences";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("PostInterestPreferencesOverlay (Phase 4E.3)", () => {
  const overlay = () =>
    read("src/components/post/PostInterestPreferencesOverlay.tsx");

  it("uses BottomDrawer without editing its source; bodyScrollable false", () => {
    const src = overlay();
    expect(src).toContain('from "../ui/BottomDrawer"');
    expect(src).toContain("bodyScrollable={false}");
    expect(src).toContain("transparentSheet");
    expect(src).toContain("backdropBlur={false}");
    expect(src).not.toContain("backdropVariant=\"strong\"");
    expect(src).not.toContain("handleFinalizePublish");
  });

  it("registers published-video obscuring while open", () => {
    const src = overlay();
    expect(src).toContain(
      'usePublishedVideoObscuringOverlay(open, "post-interest-preferences")'
    );
    expect(src).toContain('from "../../lib/publishedMedia"');
    expect(src).not.toContain("setInterval");
    expect(src).not.toContain("video.play");
  });

  it("is draft-only: onSave callback, no RPC / no local success claim", () => {
    const src = overlay();
    expect(src).toContain("onSave");
    expect(src).toContain("cloneInterestPreferencesDraft(draftRef.current)");
    expect(src).not.toContain("saveMyInterestPreferences");
    expect(src).not.toContain("getMyInterestPreferences");
    expect(src).not.toContain("supabase");
    expect(src).not.toContain("toast.success");
    expect(src).not.toContain("Preferences saved");
  });

  it("shows title, subtitle, exactly two preference actions, Cancel + Save", () => {
    const src = overlay();
    const helpers = read("src/lib/postInterestPreferences.ts");
    expect(helpers).toContain('POST_INTEREST_OVERLAY_TITLE = "Update my interests"');
    expect(helpers).toContain("POST_INTEREST_OVERLAY_SUBTITLE");
    expect(helpers).toContain("Select topics to personalize your feed.");
    expect(src).toContain("POST_INTEREST_OVERLAY_TITLE");
    expect(src).toContain("POST_INTEREST_OVERLAY_SUBTITLE");
    expect(src).toContain('data-post-interest-action="interested"');
    expect(src).toContain('data-post-interest-action="not_interested"');
    expect(src).toContain("Interested");
    expect(src).toContain("Not Interested");
    expect(src).toContain("data-post-interest-preferences-cancel");
    expect(src).toContain("data-post-interest-preferences-save");
    expect(src).toContain("Save preferences");
    // Only two preference action markers
    expect(src.match(/data-post-interest-action="/g)?.length).toBe(2);
  });

  it("separates Cancel/Save into recessed footer tray (4E.6)", () => {
    const src = overlay();
    expect(src).toContain('data-post-interest-preferences-ui="4e6"');
    expect(src).toContain("footerTrayClass");
    expect(src).toContain('data-post-interest-preferences-footer-tray="true"');
    expect(src).toContain("draftRef");
    expect(src).toContain("selectedTagsRef");
    // Preference actions stay outside the recessed tray
    const actionsAt = src.indexOf('data-post-interest-preferences-actions="true"');
    const trayAt = src.indexOf('data-post-interest-preferences-footer-tray="true"');
    expect(actionsAt).toBeGreaterThan(0);
    expect(trayAt).toBeGreaterThan(actionsAt);
  });

  it("renders selectable chips with state indicators; no per-tag action buttons", () => {
    const src = overlay();
    expect(src).toContain("data-post-interest-tag=");
    expect(src).toContain("data-post-interest-tag-state=");
    expect(src).toContain("data-post-interest-tag-indicator=");
    expect(src).toContain("formatHashtagForDisplay");
    expect(src).toContain("normalizePostInterestTags");
    expect(src).toContain("getPostTagPreferenceState");
    expect(src).not.toContain("useBoundedTagCatalogBrowser");
    expect(src).not.toContain("get_bounded_tag_catalog");
  });

  it("Cancel / X / backdrop discard via discard path; Save only when dirty", () => {
    const src = overlay();
    expect(src).toContain("const discard = () =>");
    expect(src).toContain("onClose={discard}");
    expect(src).toContain("data-post-interest-preferences-close");
    expect(src).toContain("disabled={!dirty}");
    expect(src).toContain("postInterestDraftDiffersFromBaseline");
  });

  it("does not invent swipe dismissal or edit shared hooks", () => {
    const src = overlay();
    expect(src).not.toContain("decideFiltersHandleDrag");
    expect(src).not.toContain("translateY");
    expect(src).not.toContain("useCreateKeyboardInset");
    expect(src).not.toContain("acquireBackgroundScrollLock");
  });

  it("does not mutate post tags arrays from helpers used by overlay", () => {
    const raw = ["#Food", "Coffee", "ባህል"];
    const snapshot = [...raw];
    normalizePostInterestTags(raw);
    expect(raw).toEqual(snapshot);

    const draft = {
      ...DEFAULT_INTEREST_PREFERENCES,
      home_interested_tags: ["coffee"],
    };
    const before = JSON.stringify(draft);
    applyPostInterestActionToDraft(draft, ["coffee"], "not_interested");
    expect(JSON.stringify(draft)).toBe(before);
    expect(INTEREST_PREF_TAG_ARRAY_MAX).toBe(48);
  });
});
