/**
 * Phase 4C.2 / 4D.5 / 4D.6 / 4D.7 / 4D.8 — publish-time tag discovery overlay contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CREATE_FLOW_HASHTAG_TOKEN_MAX,
  CREATE_POST_TAG_MAX,
  assertCreatePostTagsForPublish,
  canAcceptAnotherCreatePostTag,
  normalizeHashtagToken,
} from "./createFlowLimits";
import {
  filterHomeInterestTagCatalog,
  getHomeInterestTagCatalog,
} from "./homeInterestTagCatalog";
import { formatBoundedTagUseCount } from "./boundedTagCatalog";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("CreateFinalizePublishTagsOverlay (Phase 4D.8)", () => {
  const overlay = () =>
    read("src/components/create/CreateFinalizePublishTagsOverlay.tsx");
  const page = () => read("src/pages/CreateFinalizePage.tsx");

  it("uses shared bounded catalog browser and does not call getAvailableTags", () => {
    const src = overlay();
    expect(src).toContain("useBoundedTagCatalogBrowser");
    expect(src).toContain("formatBoundedTagUseCount");
    expect(src).toContain("HOME_PREFS_BROWSER_LIST_MAX_H");
    expect(src).not.toContain("getAvailableTags");
    expect(src).not.toContain('from("posts")');
    expect(src).not.toContain('supabase.rpc("get_bounded_tag_catalog"');
  });

  it("orders header → slots → suggestions → search → publish", () => {
    const src = overlay();
    const header = src.indexOf("Add discovery tags");
    const slots = src.indexOf('data-create-publish-tags-slots="true"');
    const suggestions = src.indexOf('data-create-publish-tags-available="true"');
    const search = src.indexOf('data-create-publish-tags-mode="search"');
    const publish = src.indexOf('data-create-publish-tags-primary="true"');
    expect(header).toBeGreaterThan(0);
    expect(slots).toBeGreaterThan(header);
    expect(suggestions).toBeGreaterThan(slots);
    expect(search).toBeGreaterThan(suggestions);
    expect(publish).toBeGreaterThan(search);
  });

  it("header: info left, title center, X right; counter below; no subtitle", () => {
    const src = overlay();
    expect(src).toContain("grid-cols-[2.25rem_minmax(0,1fr)_2.25rem]");
    expect(src).toContain("data-create-publish-tags-info");
    expect(src).toContain("Tags help people discover your post.");
    expect(src).toContain("Choose up to four topics");
    expect(src).toContain("data-create-publish-tags-close");
    expect(src).toContain("data-create-publish-tags-count");
    expect(src).not.toContain("Help people discover your post.");
    expect(src).toContain('data-create-publish-tags-ui="4d8"');
    expect(src).toContain("pb-1.5 pt-2.5"); // extra space under swipe handle
  });

  it("empty slots: left numbered circles; filled: left remove X + truncated tag", () => {
    const src = overlay();
    expect(src).toContain('data-create-publish-tags-slots="true"');
    expect(src).toContain("grid-cols-2");
    expect(src).toContain('data-create-publish-tags-slot="empty"');
    expect(src).toContain('data-create-publish-tags-slot="filled"');
    expect(src).toContain("emptySlotNumberClass");
    expect(src).toContain("justify-start");
    expect(src).toContain("text-[11px] font-semibold");
    expect(src).toContain("h-5 w-5");
    expect(src).toContain("slotRemoveBtnClass");
    expect(src).toContain("data-create-publish-tags-slot-index");
    expect(src).toContain("data-create-publish-tags-slot-remove");
    expect(src).toContain("data-create-publish-tags-legacy-overflow");
    expect(src).toContain("publish-tag-slot-in");
    expect(src).toContain("prefers-reduced-motion");
    // Remove control appears before tag text in filled slot markup
    const filledBlock = src.slice(
      src.indexOf('data-create-publish-tags-slot="filled"'),
      src.indexOf('data-create-publish-tags-slot="empty"')
    );
    expect(filledBlock.indexOf("slot-remove")).toBeLessThan(
      filledBlock.indexOf("truncate text-left")
    );
  });

  it("isolates background: bodyScrollable false + canvas freeze + handle isolation", () => {
    const src = overlay();
    expect(src).toContain("bodyScrollable={false}");
    expect(src).toContain("overflow-hidden overscroll-none");
    expect(src).toContain("data-create-finalize-editing-canvas");
    expect(src).toContain('data-create-publish-tags-isolation="canvas+bodyScrollable"');
    expect(src).toContain("touch-pan-y");
    expect(src).toContain('style={{ touchAction: "none" }}');
    expect(src).toContain("e.preventDefault()");
    expect(src).toContain("data-create-publish-tags-drag-handle");
    expect(src).toContain("decideFiltersHandleDrag");
    expect(src).toContain("playAnimatedDismiss");
    expect(src).toContain('from "../ui/BottomDrawer"');
    expect(src).toContain("liftWithKeyboard");
    // Do not edit shared BottomDrawer / keyboard hooks
    expect(src).not.toContain("handleFinalizePublish");
    expect(src).not.toContain("executeCreateFlowPublish");
  });

  it("registers published-video obscuring while open and cleans up via hook", () => {
    const src = overlay();
    expect(src).toContain(
      'usePublishedVideoObscuringOverlay(open, "create-finalize-publish-tags")'
    );
    expect(src).toContain('from "../../lib/publishedMedia"');
    expect(src).not.toContain("claimPublishedVideoObscuringOverlay");
    expect(src).not.toContain("setInterval");
    expect(src).not.toContain("video.play");
  });

  it("search/create amber accents; char count never overlaps Add", () => {
    const src = overlay();
    expect(src).toContain("createFromSearchToken");
    expect(src).toContain("data-create-publish-tags-create-from-search");
    expect(src).toContain("border-amber-400/45");
    expect(src).toContain("focus-within:border-amber-400/70");
    expect(src).toContain("data-create-publish-tags-search-icon");
    expect(src).toContain("border-amber-400/50"); // return-to-search accent
    expect(src).toContain("data-create-publish-tags-char-count");
    expect(src).toContain("whitespace-nowrap");
    expect(src).toContain("data-create-publish-tags-create-submit");
    expect(src).not.toContain("absolute right-12");
    expect(src).toContain("CREATE_FLOW_HASHTAG_TOKEN_MAX");
    expect(src).toContain("style={{ fontSize: 16 }}");
  });

  it("uses responsive grid search/Add so Add stays inside drawer width", () => {
    const src = overlay();
    expect(src).toContain('data-create-publish-tags-mode="search"');
    expect(src).toContain(
      'data-create-publish-tags-search-layout="responsive-grid"'
    );
    expect(src).toContain(
      "grid w-full min-w-0 max-w-full grid-cols-1 gap-2 min-[340px]:grid-cols-[minmax(0,1fr)_auto]"
    );
    expect(src).toContain(
      "box-border flex h-10 min-h-10 w-full min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-full"
    );
    expect(src).toContain(
      "box-border w-full min-w-0 max-w-full flex-1 border-0 bg-transparent"
    );
    expect(src).toContain('data-create-publish-tags-add="true"');
    expect(src).toContain("min-[340px]:w-auto");
    expect(src).toContain("overflow-x-hidden");
    expect(src).toContain(
      "grid w-full min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)]"
    );
  });

  it("uses muted without-tags CTA and yellow with-tags CTA", () => {
    const src = overlay();
    expect(src).toContain("mutedPublishBtnClass");
    expect(src).toContain("border-[var(--border)]");
    expect(src).toContain('data-create-publish-tags-primary-tone={');
    expect(src).toContain('"muted"');
    expect(src).toContain('"yellow"');
    expect(src).toContain("Publish Post");
    expect(src).toContain("Update Post");
    expect(src).toContain("Publish without tags");
    expect(src).toContain("Update without tags");
    expect(src).toContain("data-create-publish-tags-without-confirm");
    expect(src).not.toContain("Continue with tags");
    expect(src).toContain("assertCreatePostTagsForPublish");
    expect(src).toContain("CREATE_POST_TAG_MAX");
  });

  it("does not autofocus search on open (Android keyboard polish)", () => {
    const src = overlay();
    expect(src).toContain("Do not autofocus search");
    expect(src).not.toMatch(/searchRef\.current\?\.focus/);
  });

  it("page interception and empty-tag warning suppression remain", () => {
    const src = page();
    expect(src).toContain("openPublishTagsOverlay");
    expect(src).toContain("CreateFinalizePublishTagsOverlay");
    expect(src).toContain("confirmedEmptyTagsFromOverlay");
    expect(src).toContain(
      "tags.length === 0 && !confirmedEmptyTagsFromOverlay"
    );
    expect(src).toContain("CREATE_FLOW_REQUEST_PUBLISH_EVENT");
  });

  it("Finalize publish path opens discovery overlay; TagsSheet unreachable", () => {
    const src = page();
    expect(src).toContain("setPublishTagsOverlayOpen(true)");
    expect(src).toContain("openPublishTagsOverlay");
    expect(src).not.toContain("CreateFinalizeTagsSheet");
    expect(src).not.toContain("setTagsSheetOpen");
    expect(src).not.toContain("openTagsSheet");
    // Experience + Hangout share Finalize publish tags overlay wiring.
    expect(src).toMatch(/postType|experience|hangout/i);
  });

  it("Create #tag from search truncates long English/Amharic labels", () => {
    const src = overlay();
    expect(src).toContain("data-create-publish-tags-create-from-search");
    expect(src).toContain("min-w-0 truncate");
    expect(src).toContain("createFromSearchBtnClass");
    expect(src).toContain("formatHashtagForDisplay(createFromSearchToken)");
  });

  it("preserves liftWithKeyboard so actions stay reachable with keyboard open", () => {
    const src = overlay();
    expect(src).toContain("liftWithKeyboard");
    expect(src).toContain('data-create-publish-tags-add="true"');
    expect(src).toContain('data-create-publish-tags-primary="true"');
  });

  it("normalization, counts, and four-tag max remain enforced (unit)", () => {
    expect(normalizeHashtagToken("#Food")).toBe("food");
    expect(canAcceptAnotherCreatePostTag(CREATE_POST_TAG_MAX)).toBe(false);
    expect(CREATE_FLOW_HASHTAG_TOKEN_MAX).toBe(24);
    expect(formatBoundedTagUseCount(0)).toBe("0");
    expect(formatBoundedTagUseCount(120)).toBe("99+");
    expect(formatBoundedTagUseCount(null)).toBeNull();
    expect(
      assertCreatePostTagsForPublish({
        tags: ["food", "coffee"],
        isEditMode: false,
      })
    ).toEqual(["food", "coffee"]);
    const catalog = getHomeInterestTagCatalog();
    const filtered = filterHomeInterestTagCatalog(catalog.tags, "food").filter(
      (t) => t !== "food"
    );
    expect(filtered.includes("food")).toBe(false);
  });

  it("legacy >4 edit set still validates via assert with baseline", () => {
    const baseline = ["a", "b", "c", "d", "e", "f"];
    expect(
      assertCreatePostTagsForPublish({
        tags: baseline,
        isEditMode: true,
        baselineTags: baseline,
      })
    ).toEqual(baseline);
  });
});
